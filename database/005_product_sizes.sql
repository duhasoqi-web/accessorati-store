begin;
alter table public.products add column if not exists sizes jsonb check (sizes is null or jsonb_typeof(sizes)='object');
alter table public.order_items add column if not exists size text;
create or replace function public.place_order(p_key uuid,p_name text,p_phone text,p_address text,p_notes text,p_items jsonb) returns jsonb
language plpgsql security invoker set search_path=public as $$
declare cfg public.store_settings; p public.products; x record; oid uuid; amount bigint:=0; previous public.orders; n integer;
begin
 if p_key is null or p_name is null or length(trim(p_name)) not between 1 and 100 or p_phone is null or length(p_phone) not between 8 and 25 or p_address is null or length(trim(p_address)) not between 1 and 400 or length(coalesce(p_notes,''))>500 or p_items is null or jsonb_typeof(p_items)!='array' then raise exception 'Invalid order'; end if;
 if jsonb_array_length(p_items) not between 1 and 20 then raise exception 'Invalid item count'; end if;
 -- Serialize identical idempotency keys before checking; retries never reserve twice.
 perform pg_advisory_xact_lock(hashtextextended(p_key::text,0));
 select * into previous from public.orders where request_key=p_key;
 if found then return jsonb_build_object('id',previous.id,'total',previous.total,'status',previous.status); end if;
 select * into cfg from public.store_settings where id=1;
 if not found or not cfg.accepting_orders then raise exception 'Store is closed'; end if;
 select count(distinct (a.product_id,a.size)) into n from jsonb_to_recordset(p_items) as a(product_id uuid,quantity integer,size text);
 if n!=jsonb_array_length(p_items) then raise exception 'Duplicate items'; end if;
 -- Deterministic locking prevents concurrent customers from overselling stock.
 for x in select * from jsonb_to_recordset(p_items) as a(product_id uuid,quantity integer,size text) order by product_id,size loop
  if x.quantity is null or x.quantity not between 1 and 20 then raise exception 'Invalid quantity'; end if;
  select * into p from public.products where id=x.product_id for update;
  if not found or not p.active or p.is_demo or p.stock<x.quantity then raise exception 'Unavailable item'; end if;
  if (p.sizes is null and x.size is not null) or
     (p.sizes is not null and (x.size is null or coalesce((p.sizes->>x.size)::int,0)<x.quantity))
   then raise exception 'Unavailable size'; end if;
  update public.products
  set stock=stock-x.quantity,
      sizes=case when x.size is not null then jsonb_set(sizes,array[x.size],to_jsonb((sizes->>x.size)::int-x.quantity)) else sizes end
  where id=p.id;
  amount:=amount+p.price::bigint*x.quantity;
 end loop;
 insert into public.orders(request_key,customer_name,phone,address,notes,subtotal,shipping_fee,total) values(p_key,trim(p_name),trim(p_phone),trim(p_address),coalesce(p_notes,''),amount,cfg.shipping_fee,amount+cfg.shipping_fee) returning id into oid;
 for x in select * from jsonb_to_recordset(p_items) as a(product_id uuid,quantity integer,size text) order by product_id,size loop
  select * into p from public.products where id=x.product_id;
  insert into public.order_items(order_id,product_id,name,price,quantity,size) values(oid,p.id,p.name,p.price,x.quantity,x.size);
 end loop;
 return jsonb_build_object('id',oid,'total',amount+cfg.shipping_fee,'status','جديد');
end; $$;
create or replace function public.update_order_status(p_id uuid,p_status text) returns jsonb
language plpgsql security invoker set search_path=public as $$
declare o public.orders; x record;
begin
 select * into o from public.orders where id=p_id for update;
 if not found then raise exception 'Order not found'; end if;
 if p_status is null then raise exception 'Invalid status'; end if;
 if o.status=p_status then return jsonb_build_object('ok',true); end if;
 if not ((o.status='جديد' and p_status in ('قيد التجهيز','ملغي')) or (o.status='قيد التجهيز' and p_status in ('تم الشحن','ملغي')) or (o.status='تم الشحن' and p_status in ('تم التسليم','ملغي'))) then raise exception 'Invalid transition'; end if;
 if p_status='ملغي' then
  for x in select product_id,quantity,size from public.order_items where order_id=p_id order by product_id loop
   update public.products
   set stock=stock+x.quantity,
       sizes=case when x.size is not null and sizes is not null
                  then jsonb_set(sizes,array[x.size],to_jsonb(coalesce((sizes->>x.size)::int,0)+x.quantity))
                  else sizes end
   where id=x.product_id;
  end loop;
 end if;
 update public.orders set status=p_status where id=p_id;
 return jsonb_build_object('ok',true);
end; $$;

notify pgrst, 'reload schema';
commit;
