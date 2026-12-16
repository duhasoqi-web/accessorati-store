import React,{useEffect,useState}from'react';
import{ShoppingBag,Package,Layers,Settings,LogOut,Plus,X,Upload,ShieldCheck,LoaderCircle,Search,Eye,Pencil,Check}from'lucide-react';
import{request,money}from'./api';
import{promotionKey,readPromotions}from'./promotions';
const footerFields={about:'نص عن المتجر',contact:'نص تواصلي معنا',returns:'نص سياسة الاستبدال والإرجاع',privacy:'نص سياسة الخصوصية',instagram:'رابط إنستغرام المتجر'};
const emptyProduct={name:'',category_id:'',description:'',price:'',stock:0,image_url:'',active:true,is_demo:false};
const transitions={'جديد':['قيد التجهيز','ملغي'],'قيد التجهيز':['تم الشحن','ملغي'],'تم الشحن':['تم التسليم','ملغي'],'تم التسليم':[],'ملغي':[]};
export default function Admin(){
 const[authed,setAuthed]=useState(false),[loading,setLoading]=useState(true),[data,setData]=useState(null),[tab,setTab]=useState('overview'),[error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false),[mfa,setMfa]=useState(false),[editing,setEditing]=useState(null),[order,setOrder]=useState(null),[search,setSearch]=useState('');
 const [categoryEdit,setCategoryEdit]=useState(null),[sessionEnd,setSessionEnd]=useState(null),[page,setPage]=useState(0),[history,setHistory]=useState(null);
 function endSession(){location.replace('/admin?expired=1')}
 async function checkSession(){const session=await request('/admin/me');setSessionEnd(session.expiresAt);setAuthed(true)}
 useEffect(()=>{if(!authed)return;window.addEventListener('admin-session-ended',endSession);const timeout=sessionEnd?setTimeout(endSession,Math.max(0,new Date(sessionEnd).getTime()-Date.now())):null;return()=>{window.removeEventListener('admin-session-ended',endSession);clearTimeout(timeout)}},[authed,sessionEnd]);
 useEffect(()=>{if(!authed||tab!=='orders')return;let active=true;setHistory(null);request('/admin/orders/history?page='+page+'&status='+encodeURIComponent(search)).then(rows=>{if(active)setHistory(rows)}).catch(e=>{if(active)setError(e.message)});return()=>{active=false}},[authed,tab,page,search,data]);
 async function load(){const d=await request('/admin/data');setData(d)}
 useEffect(()=>{checkSession().then(load).catch(()=>{}).finally(()=>setLoading(false))},[]);
 async function action(fn){if(busy)return;setBusy(true);setError('');setNotice('');try{await fn()}catch(e){setError(e.message)}finally{setBusy(false)}}
 async function login(e){e.preventDefault();const f=new FormData(e.target);await action(async()=>{const result=await request(mfa?'/admin/verify':'/admin/login',{method:'POST',body:mfa?{code:f.get('code')}:{email:f.get('email'),password:f.get('password')}});if(result?.mfa){setMfa(true);return}await checkSession();await load()})}
 async function logout(){await action(async()=>{await request('/admin/logout',{method:'POST'});setAuthed(false);setData(null);setMfa(false)})}
 async function saveProduct(e){e.preventDefault();const f=new FormData(e.target);if(!editing.image_url){setError('ارفعي صورة المنتج من الجهاز.');return}const p={name:f.get('name'),category_id:f.get('category_id'),description:f.get('description'),price:Math.round(Number(f.get('price'))*100),original_price:f.get('original_price')?Math.round(Number(f.get('original_price'))*100):null,stock:Number(f.get('stock')),image_url:editing.image_url,active:f.get('active')==='on',is_demo:f.get('is_demo')==='on'};await action(async()=>{await request('/admin/products'+(editing.id?'/'+editing.id:''),{method:editing.id?'PUT':'POST',body:p});setEditing(null);await load();setNotice('تم حفظ المنتج')})}
 async function upload(e){const file=e.target.files?.[0];if(!file)return;await action(async()=>{const f=new FormData();f.append('file',file);const r=await request('/admin/upload',{method:'POST',body:f});setEditing(p=>({...p,image_url:r.url}));setNotice('تم رفع الصورة')})}
 async function category(e){
  e.preventDefault();
  const element=e.currentTarget;
  const form=new FormData(element);
  await action(async()=>{
   let imageUrl=String(form.get('image_url')||'').trim();
   const file=form.get('image_file');
   if(file?.size){const body=new FormData();body.append('file',file);imageUrl=(await request('/admin/upload',{method:'POST',body})).url}
   await request('/admin/categories'+(categoryEdit?'/'+categoryEdit.id:''),{method:categoryEdit?'PUT':'POST',body:{name:form.get('name'),imageUrl}});
   element.reset();setCategoryEdit(null);await load();setNotice('تم حفظ القسم');
  });
 }
 const [promotionDraft,setPromotionDraft]=useState(null);
 const promotions=promotionDraft??readPromotions(data?.settings?.footer||{});
 async function uploadPromotions(event){
  const files=Array.from(event.target.files);
  event.target.value='';
  await action(async()=>{
   for(const file of files){
    const body=new FormData();
    body.append('file',file);
    const {url}=await request('/admin/upload',{method:'POST',body});
    setPromotionDraft(current=>[...(current??promotions),{id:crypto.randomUUID(),image:url,title:''}]);
   }
  });
 }
 async function settings(e){e.preventDefault();const f=new FormData(e.target);
 const footer={...data.settings.footer};
 for(const key of Object.keys(footerFields))footer[key]=String(f.get(key)||'').trim();
 await action(async()=>{await request('/admin/settings',{method:'PUT',body:{shipping_fee:Math.round(Number(f.get('shipping_fee'))*100),accepting_orders:f.get('accepting_orders')==='on',contact_phone:f.get('contact_phone'),delivery_note:f.get('delivery_note'),footer}});await load();setPromotionDraft(null);setNotice('تم حفظ إعدادات المتجر')})}
 async function saveAds(e){
  e.preventDefault();
  const form=new FormData(e.currentTarget);
  const {shipping_fee,accepting_orders,contact_phone,delivery_note}=data.settings;
  const footer=Object.fromEntries(Object.entries(data.settings.footer||{}).filter(([key])=>!promotionKey.test(key)));
  footer.ticker=String(form.get('ticker')||'').trim();
  promotions.forEach((offer,index)=>{
   footer['promo_image_'+(index+1)]=offer.image;
   for(const field of ['title','tag','description','button','category']){
    const value=(offer[field]||'').trim();
    if(value)footer['promo_'+field+'_'+(index+1)]=value;
   }
  });
  await action(async()=>{
   await request('/admin/settings',{method:'PUT',body:{shipping_fee,accepting_orders,contact_phone,delivery_note,footer}});
   await load();
   setPromotionDraft(null);
   setNotice('تم حفظ الإعلانات والشريط');
  });
 }
 const banner=<>{error&&<div role="alert" className="error">{error}</div>}{notice&&<div role="status" className="notice"><Check size={16}/>{notice}</div>}</>;
 if(loading)return <div className="admin-loading"><LoaderCircle className="spin"/> جارٍ التحقق من صلاحية الدخول</div>;
 if(!authed)return <main className="login-page"><a className="back-store" href="/">العودة إلى المتجر</a><div className="login-decoration"><span className="logo">BMC Man<span>BMC MAN</span></span><h1>وراء كل تفصيل حلو،<br/>إدارة مرتّبة.</h1><p>مساحتك لمتابعة المنتجات والطلبات.</p><img src="/art/zena-logo.png" alt="BMC Man"/></div><section className="login-card"><div className="login-lock"><ShieldCheck size={27}/></div><span className="eyebrow">مرحبًا في مساحة الإدارة</span><h2>{mfa?'التحقق بخطوتين':'دخول إدارة المتجر'}</h2><p>{mfa?'أدخلي رمز تطبيق المصادقة لإكمال تسجيل الدخول.':'الدخول متاح لحساب الإدارة المعتمد فقط.'}</p>{new URLSearchParams(location.search).has('expired')&&<p role="status">انتهت جلسة الإدارة. سجّلي الدخول مرة ثانية.</p>}{banner}<form onSubmit={login}>{mfa?<label>رمز التحقق<input name="code" inputMode="numeric" pattern="[0-9]{6}" maxLength="6" autoComplete="one-time-code" required autoFocus dir="ltr"/></label>:<><label>البريد الإلكتروني<input name="email" type="email" required autoComplete="username" dir="ltr" maxLength="200"/></label><label>كلمة المرور<input name="password" type="password" required autoComplete="current-password" maxLength="200" dir="ltr"/></label></>}<button className="primary full" disabled={busy}>{busy?<LoaderCircle size={18} className="spin"/>:<ShieldCheck size={18}/>} {mfa?'تحقق ودخول':'تسجيل الدخول'}</button></form><div className="setup-note">إذا لم يُربط Supabase وحساب الأدمن بعد، سيبقى الدخول مغلقًا. لا يوجد حساب افتراضي أو كلمة مرور مشتركة.</div></section></main>;
 if(!data)return <div className="admin-loading">{banner}<button className="primary" onClick={()=>action(load)}>إعادة تحميل الإدارة</button><button onClick={logout}>خروج</button></div>;
 const products=data.products||[],orders=data.orders||[],cats=data.categories||[];
 const activeOrders=orders.filter(o=>o.status!=='ملغي');
 const maxStock=Math.max(1,...products.map(product=>product.stock));
 const tabs=[['overview','نظرة عامة'],['products','المخزون'],['discounts','الخصومات'],['ads','الإعلانات'],['orders','الطلبات'],['categories','الأقسام'],['settings','الإعدادات']];
 return <div className="admin-shell bmc-admin"><header className="bmc-admin-nav"><h1>إدارة BMC Man</h1><nav aria-label="أقسام الإدارة">{tabs.map(([id,label])=><button key={id} aria-pressed={tab===id} onClick={()=>{setTab(id);setSearch('')}}>{label}</button>)}</nav><a href="/">رجوع للمتجر</a><button className="logout" onClick={logout} disabled={busy} aria-label="تسجيل الخروج"><LogOut size={17}/></button></header><main className="admin-main">{banner}
 {tab==='overview'&&<><div className="bmc-stats">{[
 [money(activeOrders.filter(o=>o.status==='تم التسليم').reduce((total,o)=>total+o.total,0)),'مبيعات الطلبات المسلّمة'],
 [orders.length,'الطلبات الأخيرة'],[products.filter(p=>p.active).length,'المنتجات النشطة'],
 [products.filter(p=>p.active&&p.stock<=3).length,'منتجات بمخزون منخفض']
 ].map(([value,label])=><div key={label}><strong>{value}</strong><span>{label}</span></div>)}</div>
 <div className="table-wrap bmc-stock"><table><thead><tr><th>المنتج</th><th>المخزون</th><th>مستوى المخزون</th></tr></thead><tbody>{products.filter(p=>p.active).map(p=><tr key={p.id}><td>{p.name}</td><td>{p.stock}</td><td><progress className={p.stock<=3?'low':''} value={p.stock} max={maxStock} aria-label={'مخزون '+p.name}/></td></tr>)}</tbody></table></div></>}
 {tab==='discounts'&&<div className="admin-panel"><h2>خصومات المنتجات</h2><p>اختَر المنتج لتعديل سعر البيع والسعر قبل الخصم. أعلى خصم فعّال يظهر في الشريط المتحرّك تحت الإعلان.</p><div className="table-wrap"><table><thead><tr><th>المنتج</th><th>سعر البيع</th><th>خصم %</th><th>إدارة</th></tr></thead><tbody>{products.map(p=><tr key={p.id}><td>{p.name}</td><td>{money(p.price)}</td><td>{p.original_price>p.price?Math.round(100*(1-p.price/p.original_price)):0}%</td><td><button className="text-button" onClick={()=>setEditing({...p,price:p.price/100})}>تعديل الخصم</button></td></tr>)}</tbody></table></div></div>}
 {tab==='products'&&<div className="admin-panel"><div className="admin-toolbar"><label className="search"><Search size={17}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="ابحثي عن منتج"/></label><button className="primary" onClick={()=>setEditing({...emptyProduct,category_id:cats[0]?.id||''})}><Plus size={17}/> إضافة منتج</button></div><div className="table-wrap"><table><thead><tr><th>المنتج</th><th>القسم</th><th>السعر</th><th>المخزون</th><th>الحالة</th><th>إدارة</th></tr></thead><tbody>{products.filter(p=>p.name.includes(search)).map(p=><tr key={p.id}><td><div className="table-product"><img src={p.image_url} alt=""/>{p.name}</div></td><td>{cats.find(c=>c.id===p.category_id)?.name}</td><td>{money(p.price)}</td><td>{p.stock}</td><td>{p.is_demo?'نموذج':p.active?'نشط':'مخفي'}</td><td><button className="text-button" onClick={()=>setEditing({...p,price:p.price/100})}><Pencil size={14}/> تعديل</button>{p.active&&<button className="danger-text" disabled={busy} onClick={()=>{if(confirm('إخفاء هذا المنتج من المتجر؟'))action(async()=>{await request('/admin/products/'+p.id,{method:'DELETE'});await load()})}}>إخفاء</button>}</td></tr>)}</tbody></table></div>{products.length===0&&<p className="empty">أضيفي أول منتج لبدء تجهيز متجرك.</p>}</div>}
 {tab==='categories'&&<div className="admin-panel"><h2>{categoryEdit?'تعديل القسم':'إضافة قسم'}</h2><form className="category-form" key={categoryEdit?.id||'new'} onSubmit={category}><label>اسم القسم<input name="name" required maxLength="60" defaultValue={categoryEdit?.name}/></label><label>رابط صورة القسم HTTPS<input name="image_url" type="url" defaultValue={categoryEdit?.image_url||''}/></label><label>أو ارفعي صورة من الجهاز<input type="file" name="image_file" accept="image/jpeg,image/png,image/webp"/></label>{categoryEdit&&<button type="button" onClick={()=>setCategoryEdit(null)}>إلغاء التعديل</button>}<button className="primary" disabled={busy}>{categoryEdit?'حفظ التعديلات':<><Plus size={16}/> إضافة</>}</button></form><div className="category-admin-list">{cats.map(c=><div key={c.id}>{c.image_url&&<img className="category-preview" src={c.image_url} alt=""/>}<span>{c.name}</span><small>{products.filter(p=>p.category_id===c.id).length} منتجات</small><button className="text-button" disabled={busy} onClick={()=>{setCategoryEdit(c);requestAnimationFrame(()=>document.querySelector('.category-form input[name=name]')?.focus())}}>تعديل</button><button className="danger-text" disabled={busy} onClick={()=>{if(confirm('حذف القسم؟ يجب نقل منتجاته لقسم آخر أولًا.'))action(async()=>{await request('/admin/categories/'+c.id,{method:'DELETE'});await load()})}}>حذف</button></div>)}</div></div>}
 {tab==='orders'&&<div className="admin-panel"><div className="admin-toolbar"><p>سجل الطلبات. اضغطي على الطلب لعرضه أو طباعته.</p><select value={search} onChange={e=>{setPage(0);setSearch(e.target.value)}} aria-label="تصفية حالة الطلب"><option value="">جميع الحالات</option>{['جديد',...Object.keys(transitions).filter(s=>s!=='جديد')].map(s=><option key={s}>{s}</option>)}</select></div>{history===null?<p>جارٍ تحميل الطلبات…</p>:<OrderTable rows={history} open={setOrder}/>}<div className="order-actions"><button disabled={!page} onClick={()=>setPage(page-1)}>السابق</button><span>صفحة {page+1}</span><button disabled={history?.length!==50} onClick={()=>setPage(page+1)}>التالي</button></div></div>}
 {tab==='ads'&&<div className="admin-panel"><h2>الإعلانات</h2><form onSubmit={saveAds}><section>
 <h4>صور الإعلانات</h4>
 <label className="upload"><Upload size={17}/> إضافة صور من الجهاز<input type="file" multiple accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={uploadPromotions}/></label>
 {promotions.map((offer,index)=><div key={offer.id||offer.image+index}>
  <div className="bmc-ad-preview"><div><small>{offer.tag||'إعلانات المتجر'}</small><h3>{offer.title||'BMC Man'}</h3><p>{offer.description}</p><span>{offer.button||'تصفّح المنتجات'}</span></div><img src={offer.image} alt="معاينة الإعلان"/></div>
  <div className="form-row">{[['tag','وسم الإعلان',40],['title','العنوان',100],['description','الوصف',240],['button','نص الزر',40]].map(([field,label,max])=><label key={field}>{label}<input value={offer[field]||''} maxLength={max} disabled={busy} onChange={event=>setPromotionDraft(promotions.map((item,i)=>i===index?{...item,[field]:event.target.value}:item))}/></label>)}</div>
  <label>القسم الذي يفتحه الزر<select value={offer.category||''} disabled={busy} onChange={event=>setPromotionDraft(promotions.map((item,i)=>i===index?{...item,category:event.target.value}:item))}><option value="">كل المنتجات</option>{cats.map(category=><option key={category.id} value={category.id}>{category.name}</option>)}</select></label>
  <button type="button" className="danger-text" disabled={busy} onClick={()=>setPromotionDraft(promotions.filter((_,i)=>i!==index))}>إزالة الإعلان</button>
 </div>)}
 </section><label>الشريط المتحرّك (سطر لكل رسالة)<textarea name="ticker" rows={4} maxLength={2500} defaultValue={data.settings.footer?.ticker??'الدفع عند الاستلام'}/></label><button className="primary" disabled={busy}>حفظ الإعلانات والشريط</button></form></div>}
 {tab==='settings'&&<div className="admin-panel settings-panel"><h2>البيع والتوصيل</h2><form onSubmit={settings}><label>المبلغ المضاف لإجمالي الطلب (شيكل)<input type="number" name="shipping_fee" min="0" max="1000" step="0.01" required defaultValue={data.settings.shipping_fee/100}/></label><label>رقم تواصل المحل<input name="contact_phone" type="tel" dir="ltr" maxLength="30" defaultValue={data.settings.contact_phone}/></label><label>رسوم التوصيل<textarea name="delivery_note" maxLength="300" rows={4} defaultValue={data.settings.delivery_note}/><small>يظهر هذا النص للزبائن تحت «التوصيل والدفع».</small></label><label className="checkbox"><input name="accepting_orders" type="checkbox" defaultChecked={data.settings.accepting_orders}/> استقبال الطلبات من الموقع</label>{Object.entries(footerFields).map(([key,label])=><label key={key}>{label}<textarea name={key} rows={4} maxLength={2500} defaultValue={data.settings.footer?.[key]||''}/></label>)}<p className="small-text">فعّلي الطلبات بعد اعتماد المنتجات والأسعار الحقيقية ومناطق الخدمة وسياسة الاستبدال والإرجاع. الدفع عند الاستلام فقط.</p><button className="primary" disabled={busy}>حفظ الإعدادات</button></form></div>}
 </main>
 {editing&&<div className="overlay centered"><section className="modal admin-modal" role="dialog" aria-modal="true" aria-label="تعديل المنتج"><div className="drawer-title"><h2>{editing.id?'تعديل المنتج':'منتج جديد'}</h2><button className="icon" onClick={()=>setEditing(null)} disabled={busy} aria-label="إغلاق"><X/></button></div>{banner}<form className="product-form" onSubmit={saveProduct}><label>اسم المنتج<input name="name" required maxLength="120" defaultValue={editing.name}/></label><div className="form-row"><label>القسم<select name="category_id" defaultValue={editing.category_id} required><option value="">اختاري القسم</option>{cats.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label><label>سعر البيع (شيكل)<input type="number" name="price" min="0.01" max="100000" step="0.01" required defaultValue={editing.price}/></label><label>المخزون<input type="number" name="stock" min="0" max="100000" step="1" required defaultValue={editing.stock}/></label></div><label>السعر قبل الخصم (اختياري)<input type="number" name="original_price" min="0.02" max="100000" step="0.01" defaultValue={editing.original_price?editing.original_price/100:''}/></label><label>الوصف<textarea name="description" maxLength="2000" defaultValue={editing.description}/></label><label className="upload"><Upload size={17}/> رفع صورة (PNG / JPEG / WebP، حتى 5 MB)<input type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={upload}/></label>{editing.image_url&&<img className="upload-preview" src={editing.image_url} alt="معاينة المنتج"/>}<label className="checkbox"><input type="checkbox" name="active" defaultChecked={editing.active}/> ظاهر بالمتجر</label><label className="checkbox"><input type="checkbox" name="is_demo" defaultChecked={editing.is_demo}/> نموذج توضيحي غير قابل للشراء</label><button className="primary full" disabled={busy}>{busy?'جارٍ الحفظ…':'حفظ المنتج'}</button></form></section></div>}
 {order&&<div className="overlay centered print-order"><section className="modal" role="dialog" aria-modal="true" aria-label="تفاصيل الطلب"><div className="drawer-title"><h2>تفاصيل الطلب</h2><button className="icon" aria-label="إغلاق" onClick={()=>setOrder(null)}><X/></button></div>{banner}<div className="order-details"><h2 className="print-heading">BMC Man | ورقة تجهيز الطلب</h2><p>{new Date(order.created_at).toLocaleString('ar-PS')}</p><button className="primary print-button" onClick={()=>window.print()}>طباعة ورقة التجهيز</button><small dir="ltr">{order.id}</small><p><b>الزبون:</b> {order.customer_name}</p><p><b>الهاتف:</b> <a href={'tel:'+order.phone}>{order.phone}</a></p><p><b>العنوان:</b> {order.address}</p>{order.notes&&<p><b>ملاحظات:</b> {order.notes}</p>}<div className="order-lines">{order.order_items?.map(i=><div key={i.id}><span>{i.name} × {i.quantity}</span><strong>{money(i.price*i.quantity)}</strong></div>)}</div><p>التوصيل: {money(order.shipping_fee)}</p><h3>الإجمالي: {money(order.total)}</h3><p>الدفع عند الاستلام • الحالة: {order.status}</p><div className="order-actions">{(transitions[order.status]||[]).map(status=><button className={status==='ملغي'?'secondary':'primary'} disabled={busy} key={status} onClick={()=>{if(confirm('تغيير حالة الطلب إلى '+status+'؟'))action(async()=>{await request('/admin/orders/'+order.id,{method:'PUT',body:{status}});setOrder(o=>({...o,status}));await load();setNotice('تم تحديث حالة الطلب')})}}>{status}</button>)}</div><small>إلغاء الطلب يعيد مخزونه مرة واحدة. يمكن إلغاء الطلب بعد الشحن وقبل تسليمه.</small></div></section></div>}
 </div>;
}
function OrderTable({rows,open}){return rows.length?<div className="table-wrap"><table><thead><tr><th>رقم الطلب</th><th>الزبون</th><th>التاريخ</th><th>المجموع</th><th>الحالة</th><th>تفاصيل</th></tr></thead><tbody>{rows.map(o=><tr key={o.id}><td dir="ltr">{o.id.slice(0,8)}</td><td>{o.customer_name}</td><td>{new Date(o.created_at).toLocaleDateString('ar-PS')}</td><td>{money(o.total)}</td><td><span className="status-pill">{o.status}</span></td><td><button className="text-button" onClick={()=>open(o)}>عرض <Eye size={15}/></button></td></tr>)}</tbody></table></div>:<div className="empty"><ShoppingBag/><p>لا توجد طلبات بهذا الاختيار.</p></div>}
