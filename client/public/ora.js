const $=selector=>document.querySelector(selector);
const featured={on:true,hue:345,tag:'عبايات وفساتين',title:'أناقة أورا لكل مناسبة',sub:'اكتشفي مجموعة العبايات والفساتين واختاري القطعة اللي بتشبهك.',cta:'تصفّحي المجموعة',cat:'الكل',profile:true};
const S={products:[],cats:['عبايات','فساتين'],ticker:['الدفع عند الاستلام'],ads:[featured]};
let catalogSettings={};
const fmt=n=>new Intl.NumberFormat('he-IL',{style:'currency',currency:'ILS'}).format(n);
const dOf=p=>p.disc;
const pr=p=>p.salePrice;
const escapeHtml=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[char]);
function picture(product){
 return product.image ? '<img src="'+escapeHtml(product.image)+'" alt="'+product.name+'" loading="lazy">' : '<span class="ora-product-placeholder" aria-hidden="true">ORA</span>';
}
async function loadCatalog(){
 const response=await fetch('/api/catalog');
 if(!response.ok)throw Error('تعذّر تحميل الكتالوج.');
 const data=await response.json();
 catalogSettings=data.settings;
 const names=new Map(data.categories.map(c=>[c.id,escapeHtml(c.name)]));
 S.cats=names.size?[...names.values()]:['عبايات','فساتين'];
 const footer=data.settings.footer||{};
 renderStoreInfo(footer);
 S.ticker=(footer.ticker??'الدفع عند الاستلام').split(/\r?\n/).map(line=>line.trim()).filter(Boolean);
 const uploads=Object.keys(footer).filter(key=>/^promo_image_[1-9][0-9]*$/.test(key)&&footer[key])
  .map(key=>Number(key.slice('promo_image_'.length))).sort((a,b)=>a-b);
 S.ads=uploads.length?uploads.map(index=>{
  const field=name=>footer['promo_'+name+'_'+index];
  return {on:true,hue:345,tag:escapeHtml(field('tag')||'إعلانات المتجر'),title:escapeHtml(field('title')||'ORA'),
   sub:escapeHtml(field('description')),cat:names.get(field('category'))||'الكل',
   cta:escapeHtml(field('button')||'تصفّح المنتجات'),image:escapeHtml(field('image'))};
 }):[featured];
 S.products=(data.mode==='setup'?[]:data.products).map(p=>({
  id:p.id,rawName:p.name,name:escapeHtml(p.name),cat:names.get(p.category_id),image:p.image_url,stock:p.stock,sizes:p.sizes,demo:p.is_demo,
  hue:345,price:(p.original_price||p.price)/100,salePrice:p.price/100,
  disc:p.original_price>p.price?Math.max(1,Math.round((1-p.price/p.original_price)*100)):0
 }));
 renderStore();
}
function renderStoreInfo(footer){
 const entries={
  about:footer.about,
  delivery:['الدفع عند الاستلام.',catalogSettings.delivery_note].filter(Boolean).join('\n'),
  returns:footer.returns,
  privacy:footer.privacy,
  contact:[footer.contact,catalogSettings.contact_phone].filter(Boolean).join('\n')
 };
 const section=$('#store-info');
 for(const [key,value] of Object.entries(entries)){
  const item=section.querySelector('[data-info="'+key+'"]');
  const text=String(value??'').trim();
  item.querySelector('p').textContent=text;
  item.hidden=!text;
 }
 section.hidden=![...section.querySelectorAll('details')].some(item=>!item.hidden);
 if(footer.instagram){
  try{
   const url=new URL(footer.instagram);
   if(url.protocol==='https:'&&['instagram.com','www.instagram.com'].includes(url.hostname)){
    const link=$('#store-instagram');
    link.href=url.href;
    link.textContent='تابعينا على إنستغرام';
   }
  }catch{}
 }
}
let cart=[],cat='الكل',term='',sel={},cur=0,timer;
function toast(m){const t=$('#toast');t.textContent=m;t.classList.add('on');clearTimeout(t._t);t._t=setTimeout(()=>t.classList.remove('on'),2200)}

/* ---------- storefront ---------- */
function renderTicker(){
 const discount=Math.max(0,...S.products.filter(product=>product.stock>0&&!product.demo).map(dOf));
 const messages=discount?[`خصومات تصل إلى ${discount}% على قطع مختارة`,...S.ticker]:S.ticker;
 const ticker=$('#tk');
 ticker.parentElement.hidden=!messages.length;
 const group=messages.map(message=>`<span>${escapeHtml(message)}</span>`).join('');
 const row=`<div class="ticker-group">${group.repeat(4)}</div>`;
 ticker.innerHTML=row+row.replace('class="ticker-group"','class="ticker-group" aria-hidden="true"');
}
function renderHero(){
  const ads=S.ads.filter(a=>a.on);if(cur>=ads.length)cur=0;
  $('#slides').innerHTML=ads.map((a,i)=>`<div class="slide ${i==cur?'on':''}" style="--h:${a.hue}"><div class="txt"><span class="tag">${a.tag}</span><h1>${a.title.split(' ').map((w,j)=>`<span class="w" style="--i:${j}"><i>${w}</i></span>`).join('')}</h1><p>${a.sub}</p><button class="btn" data-go="${a.cat}">${a.cta}</button></div><div class="art">${a.profile?'<div class="ora-hero-mark" aria-hidden="true">'+`<span class="ora-mark" dir="ltr"><strong>ORA</strong><span dir="rtl">عبايات وفساتين</span></span>`+'</div>':'<img src="'+a.image+'" alt="">'}</div></div>`).join('');
  $('#hctl').innerHTML=ads.map((a,i)=>`<button class="dot ${i==cur?'on':''}" data-i="${i}" aria-label="شريحة ${i+1}"></button>`).join('');
  clearInterval(timer);if(ads.length>1)timer=setInterval(()=>{cur=(cur+1)%ads.length;renderHero()},6000);
}

function renderChips(){
  $('#chips').innerHTML=['الكل',...S.cats].map(c=>`<button class="chip ${c==cat?'on':''}" data-cat="${c}">${c}</button>`).join('');
}
const selectedSize=p=>p.sizes?(Object.hasOwn(p.sizes,sel[p.id])?sel[p.id]:Object.keys(p.sizes).find(size=>p.sizes[size]>0)??Object.keys(p.sizes)[0]):null;
const sizeStock=(p,size)=>p.sizes?(Object.hasOwn(p.sizes,size)?p.sizes[size]:0):size===null?p.stock:0;
function renderGrid(){
  const L=S.products.filter(p=>(cat=='الكل'||p.cat==cat)&&p.name.includes(escapeHtml(term)));
  $('#grid').innerHTML=L.length?L.map(p=>{
    const d=dOf(p),sizes=Object.entries(p.sizes||{}),s=selectedSize(p),stock=sizeStock(p,s);
    return `<article class="card"><div class="pic" style="--h:${p.hue}">${picture(p)}${d?`<span class="bd">-${d}%</span>`:''}<span class="st ${stock<=3?"low":""}">${stock?(stock<=3?"سينفد قريبًا · باقي "+stock:"متوفر"):"نفدت الكمية"}</span></div>
<div class="info"><h3>${p.name}</h3><div class="pr"><b>${fmt(pr(p))}</b>${d?`<s>${fmt(p.price)}</s>`:''}</div>
<div class="sizes">${sizes.map(([size,quantity])=>`<button class="sz ${size===s?"on":""}" data-p="${p.id}" data-s="${escapeHtml(size)}" aria-pressed="${size===s}">${escapeHtml(size)}${quantity===0?" · نفد":quantity<=3?" · "+quantity:""}</button>`).join("")}</div>
<button class="btn" data-add="${p.id}" ${stock?'':'disabled'}>${stock?'أضف للسلة':'غير متوفر'}</button></div></article>`}).join(''):'<p>ما في قطع بهذا الاختيار حاليًا.</p>';
}
function renderStore(){renderTicker();renderHero();renderChips();renderGrid();renderCart()}

/* ---------- cart ---------- */
const ship=()=>cart.reduce((a,l)=>a+pr(S.products.find(p=>p.id==l.id))*l.q,0);
function renderCart(){
  cart=cart.filter(l=>S.products.find(p=>p.id==l.id));
  $('#cnt').textContent=cart.reduce((a,l)=>a+l.q,0);
  $('#lines').innerHTML=cart.length?cart.map((l,i)=>{const p=S.products.find(x=>x.id==l.id);
    return `<div class="ln"><div class="th" style="--h:${p.hue}">${picture(p)}</div><div class="m"><b>${p.name}</b><br>${l.s?'المقاس '+escapeHtml(l.s)+' · ':''}${fmt(pr(p))}</div><div class="qty"><button data-q="${i}" data-d="-1">−</button>${l.q}<button data-q="${i}" data-d="1">+</button></div></div>`}).join(''):'<p>السلة فاضية. ضيف قطعة من المتجر وارجع.</p>';
  const sub=ship(),sh=Number(catalogSettings.shipping_fee||0)/100,tot=sub+sh;
  $('#cfoot').innerHTML=cart.length?`<div class="sum"><span>المجموع</span><span>${fmt(sub)}</span></div><div class="sum"><span>الشحن</span><span>${sh?fmt(sh):'مجاني'}</span></div><div class="sum t"><span>الإجمالي</span><span>${fmt(tot)}</span></div>
<input class="fld" id="cn" placeholder="الاسم"><input class="fld" id="cph" placeholder="رقم الجوال" inputmode="tel"><input class="fld" id="cc" placeholder="المدينة"><input class="fld" id="area" placeholder="المنطقة">
<button class="btn" id="chk" style="width:100%;margin-top:.8rem">أرسل الطلب</button>`:'';
}
function openCart(o){$('#drawer').classList.toggle('on',o);$('#ov').classList.toggle('on',o)}
function addCart(id){
  const p=S.products.find(x=>x.id==id),s=selectedSize(p);
  const l=cart.find(x=>x.id===id&&x.s===s);
  if((l?.q||0)>=Math.min(20,sizeStock(p,s)))return toast('وصلت للكمية المتوفرة');
  l?l.q++:cart.push({id,s,q:1});renderCart();toast('انضافت للسلة');
  const c=$('#bCart');c.classList.remove('bump');void c.offsetWidth;c.classList.add('bump');
}
let checkoutKey;
async function checkout(){
 if(!catalogSettings.accepting_orders)return toast('الطلبات مغلقة حاليًا');
 const name=$('#cn').value.trim(),phone=$('#cph').value.trim(),city=$('#cc').value.trim(),area=$('#area').value.trim();
 if(!name||!/^05[0-9]{8}$/.test(phone)||!city||!area)return toast('أكمل الاسم والجوال والمدينة والمنطقة');
 if(cart.length>20)return toast('خفّف عدد المقاسات المختلفة في الطلب');
 const button=$('#chk');button.disabled=true;
 checkoutKey??=crypto.randomUUID();
 try{
  const tokenResponse=await fetch('/api/csrf');
  if(!tokenResponse.ok)throw Error('تعذّر بدء الطلب');
  const {token}=await tokenResponse.json();
  const response=await fetch('/api/orders',{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-TOKEN':token},
   body:JSON.stringify({requestKey:checkoutKey,name,phone,city,area,items:cart.map(line=>({productId:line.id,quantity:line.q,size:line.s}))})});
  const result=await response.json();
  if(!response.ok){if(response.status<500)checkoutKey=null;throw Error(result.error||'تعذّر تسجيل الطلب');}
  cart=[];checkoutKey=null;renderCart();openCart(false);toast('وصلنا طلبك');
  loadCatalog().catch(()=>{});
 }catch(error){toast(error.message)}
 finally{button.disabled=false}
}

/* ---------- storefront events ---------- */
document.addEventListener('click',e=>{
  const t=e.target.closest('button');if(!t)return;
  if(t.dataset.cat){cat=escapeHtml(t.dataset.cat);renderChips();renderGrid()}
  if(t.dataset.go){cat=t.dataset.go;renderChips();renderGrid();$('main').scrollIntoView()}
  if(t.dataset.i){cur=+t.dataset.i;renderHero()}
  if(t.dataset.s){sel[t.dataset.p]=t.dataset.s;renderGrid()}
  if(t.dataset.add)addCart(t.dataset.add);
  if(t.dataset.q){const l=cart[+t.dataset.q];l.q+=+t.dataset.d;const p=S.products.find(x=>x.id==l.id);l.q=Math.min(l.q,20,sizeStock(p,l.s));if(l.q<=0)cart.splice(+t.dataset.q,1);renderCart()}
  if(t.id=='chk')checkout();
});
$('#bCart').onclick=()=>openCart(true);$('#xCart').onclick=$('#ov').onclick=()=>openCart(false);
$('#q').oninput=e=>{term=e.target.value.trim();renderGrid()};
const hero=$('#hero');
hero.addEventListener('pointermove',e=>{const r=hero.getBoundingClientRect(),x=(e.clientX-r.left)/r.width,y=(e.clientY-r.top)/r.height;
  hero.style.setProperty('--mx',x*100+'%');hero.style.setProperty('--my',y*100+'%');
  hero.style.setProperty('--rx',(x-.5)*24);hero.style.setProperty('--ry',(.5-y)*16)});


renderStore();
loadCatalog().catch(()=>toast('تعذّر تحميل الكتالوج'));
