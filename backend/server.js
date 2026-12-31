require('dotenv').config();
const path = require('path');
const crypto = require('crypto');
const fs = require('fs/promises');
const express = require('express');
const session = require('express-session');
const bcrypt = require('bcryptjs');
const db = require('./models');

const app = express();
const PORT = Number(process.env.PORT || 3000);
const SESSION_SECRET = process.env.SESSION_SECRET || 'development-only-secret-change-this-before-deploying';
const BEAUTY_CATEGORIES = ['Skincare','Makeup','Fragrance','Haircare','Beauty Accessories'];
const COUNTRIES = ['Australia','Austria','Belgium','Cameroon','Canada','Croatia','Cyprus','Egypt','Estonia','Finland','France','Germany','Ghana','Greece','India','Ireland','Italy','Japan','Kenya','Latvia','Lithuania','Luxembourg','Malawi','Malta','Netherlands','Nigeria','Other (international card)','Portugal','Rwanda','Senegal','Singapore','Slovakia','Slovenia','South Africa','Spain','Tanzania','Uganda','United Arab Emirates','United Kingdom','United States','Zambia'];
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '8mb' }));
class SQLiteSessionStore extends session.Store {
  get(sid, callback) { try { const row=db.prepare('SELECT sess,expires FROM sessions WHERE sid=?').get(sid); if(!row||row.expires<Date.now()){db.prepare('DELETE FROM sessions WHERE sid=?').run(sid);return callback(null,null);}callback(null,JSON.parse(row.sess)); } catch(error){callback(error);} }
  set(sid, value, callback=()=>{}) { try { const expires=value.cookie?.expires?new Date(value.cookie.expires).getTime():Date.now()+86400000;db.prepare('INSERT INTO sessions(sid,sess,expires) VALUES(?,?,?) ON CONFLICT(sid) DO UPDATE SET sess=excluded.sess,expires=excluded.expires').run(sid,JSON.stringify(value),expires);callback(null); } catch(error){callback(error);} }
  destroy(sid, callback=()=>{}) { try { db.prepare('DELETE FROM sessions WHERE sid=?').run(sid);callback(null); } catch(error){callback(error);} }
  touch(sid, value, callback=()=>{}) { try { const expires=value.cookie?.expires?new Date(value.cookie.expires).getTime():Date.now()+86400000;db.prepare('UPDATE sessions SET expires=? WHERE sid=?').run(expires,sid);callback(null); } catch(error){callback(error);} }
}
const sqliteSessionStore=new SQLiteSessionStore();
app.use(session({ name: 'marketly.sid', secret: SESSION_SECRET, store:sqliteSessionStore, resave: false, saveUninitialized: false, cookie: { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 7 * 24 * 60 * 60 * 1000 } }));
app.use(express.static(path.join(__dirname, '../frontend')));

const asyncRoute = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const clean = (v, max = 200) => String(v ?? '').trim().slice(0, max);
function auth(req, res, next) { if (!req.session.userId) return res.status(401).json({ message: 'Please sign in to continue.' }); next(); }
function customerOnly(req, res, next) { const user=db.prepare('SELECT role FROM users WHERE id=?').get(req.session.userId); if(!user||user.role!=='customer') return res.status(403).json({message:'Admin accounts cannot use the shopping cart or place customer orders.'}); next(); }
function admin(req, res, next) { const user = db.prepare('SELECT role FROM users WHERE id=?').get(req.session.userId); if (!user || user.role !== 'admin') return res.status(403).json({ message: 'Administrator access required.' }); next(); }
function expireFlashDeals(){db.prepare("UPDATE flash_deals SET enabled=0,updated_at=CURRENT_TIMESTAMP WHERE enabled=1 AND (end_at<=? OR sold_count>=allocated_stock)").run(new Date().toISOString());}
function flashDealState(productId,now=new Date().toISOString()){
 const deal=db.prepare('SELECT * FROM flash_deals WHERE product_id=? AND enabled=1 AND start_at<=? AND end_at>? AND sold_count<allocated_stock').get(productId,now,now);
 if(!deal)return null;
 const reserved=db.prepare("SELECT COALESCE(SUM(quantity),0) AS quantity FROM flash_deal_reservations WHERE deal_id=? AND status='reserved'").get(deal.id).quantity;
 return {id:deal.id,discountPercent:deal.discount_percent,discountPrice:deal.discount_price,startAt:deal.start_at,endAt:deal.end_at,allocatedStock:deal.allocated_stock,sold:deal.sold_count,reserved,remaining:Math.max(0,deal.allocated_stock-deal.sold_count-reserved)};
}
function regularStockAvailable(productId,stock){
 const reserved=db.prepare("SELECT COALESCE(SUM(oi.quantity),0) AS quantity FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE oi.product_id=? AND oi.flash_deal_id IS NULL AND ((o.payment_status IN ('pending','initiation_unknown') AND o.status NOT IN ('Payment Failed','Cancelled')) OR (o.inventory_status='reserved' AND o.status IN ('Pending','Processing','Shipped','Out for Delivery')))").get(productId).quantity;
 return Math.max(0,Number(stock)-Number(reserved));
}
function storeProduct(product){
 const deal=flashDealState(product.id);if(deal)return {...product,regularPrice:product.price,price:deal.discountPrice,compareAtPrice:product.price,availableStock:deal.remaining,flashDeal:deal};
 return {...product,availableStock:regularStockAvailable(product.id,product.stock),flashDeal:null};
}
app.get('/api/csrf', (req,res) => { req.session.csrfToken ||= crypto.randomBytes(32).toString('hex'); res.json({ token: req.session.csrfToken }); });
app.use('/api', (req,res,next) => { if (!['POST','PUT','PATCH','DELETE'].includes(req.method) || req.path === '/auth/login' || req.path === '/auth/register') return next(); if (!req.session.csrfToken || req.get('x-csrf-token') !== req.session.csrfToken) return res.status(403).json({message:'Security token expired. Refresh and try again.'}); next(); });
app.get('/api/health', (req,res) => res.json({status:'ok', database:'connected'}));
app.post('/api/admin/uploads', auth, admin, asyncRoute(async(req,res) => {
 const match=String(req.body.data||'').match(/^data:image\/(jpeg|png|webp|gif);base64,([A-Za-z0-9+/]+=*)$/);
 if(!match)return res.status(400).json({message:'Choose a JPEG, PNG, WebP, or GIF image.'});
 const bytes=Buffer.from(match[2],'base64'),type=match[1],maxBytes=5*1024*1024;
 if(!bytes.length||bytes.length>maxBytes)return res.status(413).json({message:'Images must be 5 MB or smaller.'});
 const validSignature=type==='jpeg'?bytes[0]===0xff&&bytes[1]===0xd8&&bytes[2]===0xff
  :type==='png'?bytes.subarray(0,8).equals(Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]))
  :type==='gif'?['GIF87a','GIF89a'].includes(bytes.subarray(0,6).toString())
  :bytes.subarray(0,4).toString()==='RIFF'&&bytes.subarray(8,12).toString()==='WEBP';
 if(!validSignature)return res.status(400).json({message:'The selected file does not match its image type.'});
 const extension={jpeg:'jpg',png:'png',webp:'webp',gif:'gif'}[type],filename=`${crypto.randomUUID()}.${extension}`;
 const directory=path.join(__dirname,'../frontend/uploads');
 await fs.mkdir(directory,{recursive:true});
 await fs.writeFile(path.join(directory,filename),bytes,{flag:'wx'});
 res.status(201).json({image:`/uploads/${filename}`});
}));
app.post('/api/newsletter', (req,res) => {
 const email=clean(req.body.email,254).toLowerCase();
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return res.status(400).json({message:'Enter a valid email address.'});
 db.prepare('INSERT INTO newsletter_subscribers(email) VALUES(?) ON CONFLICT(email) DO NOTHING').run(email);
 res.status(201).json({message:'You’re on the list. Thanks for joining us.'});
});
app.get('/api/products', (req,res) => {
 expireFlashDeals();
 const where=[`category IN (${BEAUTY_CATEGORIES.map(()=>'?').join(',')})`], args=[...BEAUTY_CATEGORIES]; if(req.query.category && req.query.category!=='All'){where.push('category=?');args.push(clean(req.query.category,60));}
 if(req.query.search){where.push('(name LIKE ? OR description LIKE ? OR category LIKE ?)'); const s=`%${clean(req.query.search,80)}%`;args.push(s,s,s);}
 const sorts={featured:'featured DESC, reviewCount DESC',priceAsc:'price ASC',priceDesc:'price DESC',rating:'rating DESC, reviewCount DESC',newest:'id DESC'};
 res.json(db.prepare(`SELECT * FROM products ${where.length?'WHERE '+where.join(' AND '):''} ORDER BY ${sorts[req.query.sort]||sorts.featured}`).all(...args).map(storeProduct));
});
app.get('/api/flash-deals',(req,res)=>{expireFlashDeals();const now=new Date().toISOString();const products=db.prepare(`SELECT p.* FROM products p JOIN flash_deals d ON d.product_id=p.id WHERE p.category IN (${BEAUTY_CATEGORIES.map(()=>'?').join(',')}) AND d.enabled=1 AND d.start_at<=? AND d.end_at>? AND d.sold_count<d.allocated_stock ORDER BY d.end_at ASC`).all(...BEAUTY_CATEGORIES,now,now).map(storeProduct).filter(product=>product.flashDeal);res.json(products);});
app.get('/api/products/:id', (req,res) => { expireFlashDeals();const product=db.prepare('SELECT * FROM products WHERE id=?').get(Number(req.params.id)); if(!product||!BEAUTY_CATEGORIES.includes(product.category))return res.status(404).json({message:'Product not found.'});res.json(storeProduct(product)); });
app.post('/api/auth/register', asyncRoute(async(req,res)=>{
 const name=clean(req.body.name,80),email=clean(req.body.email,254).toLowerCase(),password=String(req.body.password||'');
 if(name.length<2)return res.status(400).json({message:'Please enter your name.'});if(!/^\S+@\S+\.\S+$/.test(email))return res.status(400).json({message:'Enter a valid email address.'});if(password.length<8||password.length>128)return res.status(400).json({message:'Password must be at least 8 characters.'});
 if(db.prepare('SELECT id FROM users WHERE email=?').get(email))return res.status(409).json({message:'An account with this email already exists.'});
 const role=process.env.ADMIN_EMAIL&&email===process.env.ADMIN_EMAIL.trim().toLowerCase()?'admin':'customer';const result=db.prepare('INSERT INTO users(name,email,password_hash,role) VALUES(?,?,?,?)').run(name,email,await bcrypt.hash(password,12),role);await new Promise((resolve,reject)=>req.session.regenerate(err=>err?reject(err):resolve()));req.session.userId=result.lastInsertRowid;req.session.csrfToken=crypto.randomBytes(32).toString('hex');res.status(201).json({csrfToken:req.session.csrfToken,user:{id:result.lastInsertRowid,name,email,role}});
}));
app.post('/api/auth/login', asyncRoute(async(req,res)=>{const email=clean(req.body.email,254).toLowerCase(),password=String(req.body.password||''),user=db.prepare('SELECT * FROM users WHERE email=?').get(email);if(!user||!await bcrypt.compare(password,user.password_hash))return res.status(401).json({message:'Email or password is incorrect.'});req.session.regenerate(err=>{if(err)throw err;req.session.userId=user.id;req.session.csrfToken=crypto.randomBytes(32).toString('hex');res.json({csrfToken:req.session.csrfToken,user:{id:user.id,name:user.name,email:user.email,role:user.role}});});}));
app.post('/api/auth/logout',auth,(req,res)=>req.session.destroy(()=>res.json({message:'Signed out.'})));
app.get('/api/auth/me',auth,(req,res)=>{const u=db.prepare('SELECT id,name,email,role FROM users WHERE id=?').get(req.session.userId);if(!u)return res.status(401).json({message:'Account not found.'});if(u.role==='admin')db.prepare('DELETE FROM cart_items WHERE user_id=?').run(u.id);res.json(u);});
app.put('/api/profile',auth,customerOnly,(req,res)=>{const name=clean(req.body.name,80),email=clean(req.body.email,254).toLowerCase();if(name.length<2||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return res.status(400).json({message:'Enter a valid name and email address.'});try{db.prepare('UPDATE users SET name=?,email=? WHERE id=?').run(name,email,req.session.userId);}catch(error){if(error.code==='SQLITE_CONSTRAINT_UNIQUE')return res.status(409).json({message:'That email is already in use.'});throw error;}res.json(db.prepare('SELECT id,name,email,role FROM users WHERE id=?').get(req.session.userId));});
app.post('/api/profile/password',auth,customerOnly,asyncRoute(async(req,res)=>{const current=String(req.body.currentPassword||''),next=String(req.body.newPassword||''),user=db.prepare('SELECT password_hash FROM users WHERE id=?').get(req.session.userId);if(next.length<8||next.length>128)return res.status(400).json({message:'New password must be 8–128 characters.'});if(!await bcrypt.compare(current,user.password_hash))return res.status(400).json({message:'Current password is incorrect.'});db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(await bcrypt.hash(next,12),req.session.userId);res.json({message:'Password updated.'});}));
app.get('/api/addresses',auth,customerOnly,(req,res)=>res.json(db.prepare('SELECT * FROM user_addresses WHERE user_id=? ORDER BY id DESC').all(req.session.userId)));
app.post('/api/addresses',auth,customerOnly,(req,res)=>{const a=req.body,label=clean(a.label||'Home',40),name=clean(a.name,100),phone=clean(a.phone,30),line1=clean(a.line1,150),city=clean(a.city,80),postal=clean(a.postalCode,20),country=clean(a.country,80);if([name,phone,line1,city,postal,country].some(v=>!v))return res.status(400).json({message:'Complete all address fields.'});const result=db.prepare('INSERT INTO user_addresses(user_id,label,name,phone,line1,city,postal_code,country) VALUES(?,?,?,?,?,?,?,?)').run(req.session.userId,label,name,phone,line1,city,postal,country);res.status(201).json(db.prepare('SELECT * FROM user_addresses WHERE id=?').get(result.lastInsertRowid));});
app.delete('/api/addresses/:id',auth,customerOnly,(req,res)=>{const result=db.prepare('DELETE FROM user_addresses WHERE id=? AND user_id=?').run(Number(req.params.id),req.session.userId);if(!result.changes)return res.status(404).json({message:'Saved address not found.'});res.json({message:'Address removed.'});});
app.get('/api/wishlist',auth,customerOnly,(req,res)=>res.json(db.prepare('SELECT p.* FROM wishlist_items w JOIN products p ON p.id=w.product_id WHERE w.user_id=? AND p.category IN ('+BEAUTY_CATEGORIES.map(()=>'?').join(',')+') ORDER BY w.created_at DESC').all(req.session.userId,...BEAUTY_CATEGORIES).map(storeProduct)));
app.post('/api/wishlist/:productId',auth,customerOnly,(req,res)=>{const id=Number(req.params.productId);if(!db.prepare('SELECT 1 FROM products WHERE id=? AND category IN ('+BEAUTY_CATEGORIES.map(()=>'?').join(',')+')').get(id,...BEAUTY_CATEGORIES))return res.status(404).json({message:'Product not found.'});db.prepare('INSERT OR IGNORE INTO wishlist_items(user_id,product_id) VALUES(?,?)').run(req.session.userId,id);res.status(201).json({message:'Saved to your wishlist.'});});
app.delete('/api/wishlist/:productId',auth,customerOnly,(req,res)=>{db.prepare('DELETE FROM wishlist_items WHERE user_id=? AND product_id=?').run(req.session.userId,Number(req.params.productId));res.json({message:'Removed from your wishlist.'});});
app.get('/api/products/:id/reviews',(req,res)=>res.json(db.prepare("SELECT r.rating,r.review,r.created_at,substr(u.name,1,instr(u.name||' ',' ')-1)||' · verified client' AS customer_name FROM product_reviews r JOIN users u ON u.id=r.user_id WHERE r.product_id=? ORDER BY r.created_at DESC").all(Number(req.params.id))));
app.post('/api/products/:id/reviews',auth,customerOnly,(req,res)=>{const productId=Number(req.params.id),rating=Number(req.body.rating),review=clean(req.body.review,1000);if(!Number.isInteger(rating)||rating<1||rating>5||review.length<5)return res.status(400).json({message:'Choose 1–5 stars and write at least five characters.'});if(!db.prepare("SELECT 1 FROM order_items i JOIN orders o ON o.id=i.order_id WHERE i.product_id=? AND o.user_id=? AND (o.payment_status='paid' OR o.status IN ('Processing','Shipped','Out for Delivery','Delivered')) LIMIT 1").get(productId,req.session.userId))return res.status(403).json({message:'Customers with an order being processed or delivered can leave a review.'});db.prepare('INSERT INTO product_reviews(user_id,product_id,rating,review) VALUES(?,?,?,?) ON CONFLICT(user_id,product_id) DO UPDATE SET rating=excluded.rating,review=excluded.review,created_at=CURRENT_TIMESTAMP').run(req.session.userId,productId,rating,review);const aggregate=db.prepare('SELECT AVG(rating) AS rating,COUNT(*) AS count FROM product_reviews WHERE product_id=?').get(productId);db.prepare('UPDATE products SET rating=?,reviewCount=? WHERE id=?').run(aggregate.rating,aggregate.count,productId);res.status(201).json({message:'Thank you for reviewing this piece.'});});
app.get('/api/cart',auth,customerOnly,(req,res)=>{expireFlashDeals();const items=db.prepare('SELECT ci.product_id AS productId,ci.quantity,p.name,p.price,p.image,p.stock,p.category FROM cart_items ci JOIN products p ON p.id=ci.product_id WHERE ci.user_id=? AND p.category IN ('+BEAUTY_CATEGORIES.map(()=>'?').join(',')+')').all(req.session.userId,...BEAUTY_CATEGORIES);res.json(items.map(item=>{const product=storeProduct({...item,id:item.productId});return {...item,price:product.price,regularPrice:product.regularPrice||item.price,compareAtPrice:product.compareAtPrice,availableStock:product.availableStock,flashDeal:product.flashDeal};}));});
app.put('/api/cart',auth,customerOnly,(req,res)=>{expireFlashDeals();const items=Array.isArray(req.body.items)?req.body.items:[];const tx=db.transaction(()=>{db.prepare('DELETE FROM cart_items WHERE user_id=?').run(req.session.userId);for(const i of items){const id=Number(i.productId),q=Number(i.quantity),product=db.prepare('SELECT * FROM products WHERE id=?').get(id);if(!Number.isInteger(id)||!Number.isInteger(q)||q<1||q>99||!product||!BEAUTY_CATEGORIES.includes(product.category))throw Object.assign(new Error('One or more cart items are invalid.'),{status:400});const deal=flashDealState(id),available=deal?deal.remaining:regularStockAvailable(id,product.stock);if(q>available)throw Object.assign(new Error(`${product.name} has only ${available} available${deal?' at the flash deal price':''}.`),{status:409});db.prepare('INSERT INTO cart_items(user_id,product_id,quantity) VALUES(?,?,?)').run(req.session.userId,id,q);}});tx();res.json({message:'Cart saved.'});});
app.get('/api/countries',(req,res)=>res.json([...COUNTRIES].sort((a,b)=>a.localeCompare(b))));
app.get('/api/checkout/quote',auth,customerOnly,(req,res)=>{
 expireFlashDeals();
 const cart=db.prepare('SELECT ci.product_id,ci.quantity,p.name,p.price,p.stock,p.category FROM cart_items ci JOIN products p ON p.id=ci.product_id WHERE ci.user_id=?').all(req.session.userId);
 if(!cart.length)return res.status(400).json({message:'Your cart is empty.'});
 let subtotal=0,discount=0;
 for(const item of cart){
  if(!BEAUTY_CATEGORIES.includes(item.category))return res.status(409).json({message:'Your cart contains an item outside the AURELLE beauty collection. Please refresh your cart.'});
  const deal=flashDealState(item.product_id),available=deal?deal.remaining:regularStockAvailable(item.product_id,item.stock);
  if(item.quantity>available)return res.status(409).json({message:`${item.name} has only ${available} available${deal?' at the flash deal price':''}.`});
  const unit=deal?deal.discountPrice:item.price;subtotal+=unit*item.quantity;if(deal)discount+=(item.price-unit)*item.quantity;
 }
 const shippingMethod=clean(req.query.shippingMethod,20)==='express'?'express':'standard';
 const shipping=shippingMethod==='express'?30:(subtotal>=150?0:15),tax=subtotal*(Number(process.env.TAX_RATE||0)/100);
 res.json({currency:'USD',subtotal:Math.round(subtotal*100)/100,discount:Math.round(discount*100)/100,shippingMethod,shipping,tax:Math.round(tax*100)/100,total:Math.round((subtotal+shipping+tax)*100)/100});
});
app.get('/api/orders',auth,(req,res)=>res.json(db.prepare("SELECT o.*, (SELECT json_group_array(json_object('name',oi.name,'image',oi.image,'price',oi.price,'quantity',oi.quantity)) FROM order_items oi WHERE oi.order_id=o.id) AS items,sd.tracking_number FROM orders o LEFT JOIN shipping_details sd ON sd.order_id=o.id WHERE o.user_id=? ORDER BY o.created_at DESC").all(req.session.userId).map(o=>({...o,items:JSON.parse(o.items)}))));
app.post('/api/orders',auth,customerOnly,(req,res)=>{
 const idem=clean(req.get('idempotency-key'),100);if(idem.length<12)return res.status(400).json({message:'Order request key is missing. Please retry.'});
 const previous=db.prepare('SELECT r.user_id,o.id,o.order_number,o.status FROM order_requests r JOIN orders o ON o.id=r.order_id WHERE r.idempotency_key=?').get(idem);
 if(previous){if(previous.user_id!==req.session.userId)return res.status(409).json({message:'This order request key was already used.'});return res.json({orderId:previous.id,orderNumber:previous.order_number,status:previous.status,reused:true});}
 const customer=db.prepare('SELECT name,email FROM users WHERE id=?').get(req.session.userId),address=req.body.address||{},country=clean(address.country,80);
 const data={name:clean(address.name,100),line1:clean(address.line1,150),city:clean(address.city,80),postalCode:clean(address.postalCode,20),country,phone:clean(address.phone,30),shippingMethod:req.body.shippingMethod==='express'?'express':'standard'};
 if(!COUNTRIES.includes(country)||[data.name,data.line1,data.city,data.postalCode,data.phone].some(v=>!v))return res.status(400).json({message:'Complete all contact and delivery details and choose a supported country.'});
 const orderNumber=`AU-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
 const created=db.transaction(()=>{
  const cart=db.prepare('SELECT ci.product_id,ci.quantity,p.name,p.image,p.price,p.stock,p.category FROM cart_items ci JOIN products p ON p.id=ci.product_id WHERE ci.user_id=?').all(req.session.userId);
  if(!cart.length||cart.length>30)throw Object.assign(new Error('Your shopping cart is empty or too large.'),{status:400});
  let subtotal=0,discount=0;const lines=[];
  for(const item of cart){
   if(!BEAUTY_CATEGORIES.includes(item.category))throw Object.assign(new Error('Your cart contains an item outside the AURELLE beauty collection. Please refresh your cart.'),{status:409});
   const deal=flashDealState(item.product_id),available=deal?deal.remaining:regularStockAvailable(item.product_id,item.stock);
   if(item.quantity>available)throw Object.assign(new Error(`${item.name} has only ${available} available${deal?' at the flash deal price':''}.`),{status:409});
   const unit=deal?deal.discountPrice:Number(item.price);subtotal+=unit*item.quantity;if(deal)discount+=(Number(item.price)-unit)*item.quantity;lines.push({...item,unit,dealId:deal?.id||null});
  }
  subtotal=Math.round(subtotal*100)/100;discount=Math.round(discount*100)/100;
  const shipping=data.shippingMethod==='express'?30:(subtotal>=150?0:15),tax=subtotal*(Number(process.env.TAX_RATE||0)/100),total=Math.round((subtotal+shipping+tax)*100)/100;
  if(!Number.isFinite(tax)||tax<0)throw Object.assign(new Error('Store tax configuration is invalid.'),{status:500});
  const inserted=db.prepare("INSERT INTO orders(order_number,user_id,total,subtotal,shipping_fee,tax,discount,currency,exchange_rate,address_name,address_line1,address_city,address_postal_code,address_country,shipping_method,status,payment_status,inventory_status,payment_method,customer_email,customer_phone) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)").run(orderNumber,req.session.userId,total,subtotal,shipping,Math.round(tax*100)/100,discount,'USD',1,data.name,data.line1,data.city,data.postalCode,country,data.shippingMethod,'Pending','unpaid','reserved','',customer.email,data.phone);
  const orderId=inserted.lastInsertRowid,insertItem=db.prepare('INSERT INTO order_items(order_id,product_id,name,image,price,quantity,flash_deal_id) VALUES(?,?,?,?,?,?,?)');
  for(const item of lines){insertItem.run(orderId,item.product_id,item.name,item.image,item.unit,item.quantity,item.dealId);if(item.dealId)db.prepare("INSERT INTO flash_deal_reservations(order_id,deal_id,product_id,quantity,status) VALUES(?,?,?,?,'reserved')").run(orderId,item.dealId,item.product_id,item.quantity);}
  db.prepare('INSERT INTO shipping_details(order_id,recipient_name,email,phone,address_line1,city,postal_code,country) VALUES(?,?,?,?,?,?,?,?)').run(orderId,data.name,customer.email,data.phone,data.line1,data.city,data.postalCode,country);
  db.prepare('INSERT INTO order_requests(idempotency_key,user_id,order_id) VALUES(?,?,?)').run(idem,req.session.userId,orderId);
  db.prepare('DELETE FROM cart_items WHERE user_id=?').run(req.session.userId);
  return {orderId,total};
 });
 const order=created();res.status(201).json({orderId:order.orderId,orderNumber,status:'Pending',currency:'USD',total:order.total,message:'Your order was placed successfully.'});
});
app.get('/api/orders/:id',auth,(req,res)=>{const order=db.prepare('SELECT * FROM orders WHERE id=? AND user_id=?').get(Number(req.params.id),req.session.userId);if(!order)return res.status(404).json({message:'Order not found.'});order.items=db.prepare('SELECT name,image,price,quantity FROM order_items WHERE order_id=?').all(order.id);order.shipping=db.prepare('SELECT recipient_name,email,phone,address_line1,city,postal_code,country,tracking_number,delivery_note FROM shipping_details WHERE order_id=?').get(order.id);res.json(order);});
function productInput(b){const gallery=String(b.gallery||'').split(',').map(value=>clean(value,1000)).filter(Boolean).slice(0,5);if(gallery.some(image=>{try{const url=new URL(image);return !['http:','https:'].includes(url.protocol);}catch{return image.includes('\\')||image.replace(/^\/+/, '').split('/').includes('..');}}))return null;const p={name:clean(b.name,120),category:clean(b.category,60),description:clean(b.description,1000),image:clean(b.image,1000),gallery:JSON.stringify(gallery),price:Number(b.price),compare_at_price:b.compareAtPrice?Number(b.compareAtPrice):null,rating:b.rating==null||b.rating===''?4.5:Number(b.rating),review_count:Number(b.reviewCount||0),stock:Number(b.stock??100),badge:clean(b.badge,40),featured:b.featured?1:0};if(!p.name||!BEAUTY_CATEGORIES.includes(p.category)||!p.description||!p.image||!Number.isFinite(p.price)||p.price<0||!Number.isInteger(p.stock)||p.stock<0)return null;return p;}
function flashDealInput(body,product){
 const discountPercent=Number(body.discountPercent),discountPrice=Number(body.discountPrice),allocatedStock=Number(body.allocatedStock),start=Date.parse(body.startAt),end=Date.parse(body.endAt);
 if(!Number.isFinite(discountPercent)||discountPercent<=0||discountPercent>=100||!Number.isFinite(discountPrice)||discountPrice<=0||discountPrice>=product.price||Math.abs(discountPrice-(product.price*(1-discountPercent/100)))>0.02||!Number.isInteger(allocatedStock)||allocatedStock<1||!Number.isFinite(start)||!Number.isFinite(end)||end<=start)return null;
 return {discountPercent,discountPrice:Math.round(discountPrice*100)/100,allocatedStock,startAt:new Date(start).toISOString(),endAt:new Date(end).toISOString()};
}
app.get('/api/admin/products',auth,admin,(req,res)=>res.json(db.prepare(`SELECT * FROM products WHERE category IN (${BEAUTY_CATEGORIES.map(()=>'?').join(',')}) ORDER BY id DESC`).all(...BEAUTY_CATEGORIES)));
app.get('/api/admin/customers',auth,admin,(req,res)=>res.json(db.prepare("SELECT u.id,u.name,u.email,u.created_at,COUNT(o.id) AS order_count,COALESCE(SUM(CASE WHEN o.status!='Cancelled' THEN o.total ELSE 0 END),0) AS order_total FROM users u LEFT JOIN orders o ON o.user_id=u.id WHERE u.role='customer' GROUP BY u.id ORDER BY u.created_at DESC").all()));
app.get('/api/admin/flash-deals',auth,admin,(req,res)=>{expireFlashDeals();const now=new Date().toISOString();const deals=db.prepare(`SELECT d.*,p.name,p.image,p.price AS regular_price FROM flash_deals d JOIN products p ON p.id=d.product_id WHERE p.category IN (${BEAUTY_CATEGORIES.map(()=>'?').join(',')}) ORDER BY d.updated_at DESC`).all(...BEAUTY_CATEGORIES).map(deal=>{const reserved=db.prepare("SELECT COALESCE(SUM(quantity),0) AS quantity FROM flash_deal_reservations WHERE deal_id=? AND status='reserved'").get(deal.id).quantity;const status=deal.end_at<=now?'Expired':deal.sold_count>=deal.allocated_stock?'Sold out':!deal.enabled?'Inactive':deal.start_at>now?'Scheduled':'Live';return {...deal,reserved,remaining:Math.max(0,deal.allocated_stock-deal.sold_count-reserved),status};});res.json(deals);});
app.put('/api/admin/flash-deals/:productId',auth,admin,(req,res)=>{
 const productId=Number(req.params.productId),product=db.prepare('SELECT * FROM products WHERE id=?').get(productId);if(!product||!BEAUTY_CATEGORIES.includes(product.category))return res.status(404).json({message:'Beauty product not found.'});
 const input=flashDealInput(req.body,product);if(!input)return res.status(400).json({message:'Check the deal percentage, price, dates, and allocated quantity.'});
 const existing=db.prepare('SELECT * FROM flash_deals WHERE product_id=?').get(productId),reserved=existing?db.prepare("SELECT COALESCE(SUM(quantity),0) AS quantity FROM flash_deal_reservations WHERE deal_id=? AND status='reserved'").get(existing.id).quantity:0;
 if(existing&&input.allocatedStock<existing.sold_count+reserved)return res.status(409).json({message:`At least ${existing.sold_count+reserved} deal units are already sold or reserved.`});
 db.prepare("INSERT INTO flash_deals(product_id,discount_percent,discount_price,start_at,end_at,allocated_stock,sold_count,enabled) VALUES(@productId,@discountPercent,@discountPrice,@startAt,@endAt,@allocatedStock,0,1) ON CONFLICT(product_id) DO UPDATE SET discount_percent=excluded.discount_percent,discount_price=excluded.discount_price,start_at=excluded.start_at,end_at=excluded.end_at,allocated_stock=excluded.allocated_stock,enabled=1,updated_at=CURRENT_TIMESTAMP").run({productId,...input});
 expireFlashDeals();res.json({message:'Flash deal saved.'});
});
app.delete('/api/admin/flash-deals/:id',auth,admin,(req,res)=>{const id=Number(req.params.id),result=db.prepare("UPDATE flash_deals SET enabled=0,updated_at=CURRENT_TIMESTAMP WHERE id=? AND enabled=1").run(id);if(!result.changes)return res.status(404).json({message:'Flash deal not found.'});res.json({message:'Flash deal deactivated.'});});
app.post('/api/admin/products',auth,admin,(req,res)=>{const p=productInput(req.body);if(!p)return res.status(400).json({message:'Please check the product details and image gallery URLs.'});const r=db.prepare('INSERT INTO products(name,category,description,image,gallery,price,compareAtPrice,rating,reviewCount,stock,badge,featured) VALUES(@name,@category,@description,@image,@gallery,@price,@compare_at_price,@rating,@review_count,@stock,@badge,@featured)').run(p);res.status(201).json(db.prepare('SELECT * FROM products WHERE id=?').get(r.lastInsertRowid));});
app.put('/api/admin/products/:id',auth,admin,(req,res)=>{const p=productInput(req.body);if(!p)return res.status(400).json({message:'Please check the product details and image gallery URLs.'});const deal=db.prepare('SELECT * FROM flash_deals WHERE product_id=? AND enabled=1').get(Number(req.params.id));if(deal&&(p.price<=deal.discount_price||Math.abs(deal.discount_price-(p.price*(1-deal.discount_percent/100)))>0.02))return res.status(409).json({message:'Update or deactivate this product’s flash deal before changing its regular price.'});const r=db.prepare('UPDATE products SET name=@name,category=@category,description=@description,image=@image,gallery=@gallery,price=@price,compareAtPrice=@compare_at_price,rating=@rating,reviewCount=@review_count,stock=@stock,badge=@badge,featured=@featured WHERE id=@id').run({...p,id:Number(req.params.id)});if(!r.changes)return res.status(404).json({message:'Product not found.'});res.json(db.prepare('SELECT * FROM products WHERE id=?').get(Number(req.params.id)));});
app.delete('/api/admin/products/:id',auth,admin,(req,res)=>{const id=Number(req.params.id),reserved=db.prepare("SELECT 1 FROM flash_deal_reservations WHERE product_id=? AND status='reserved' LIMIT 1").get(id);if(reserved)return res.status(409).json({message:'This product is part of an active order. Try again after the order is processed or cancelled.'});if(!db.prepare('DELETE FROM products WHERE id=?').run(id).changes)return res.status(404).json({message:'Product not found.'});res.json({message:'Product removed.'});});
app.get('/api/admin/reports',auth,admin,(req,res)=>{
 const orderStatusSummary=db.prepare('SELECT status,COUNT(*) AS count FROM orders GROUP BY status ORDER BY status').all();
 const orderCount=db.prepare('SELECT COUNT(*) AS count FROM orders').get().count,customerCount=db.prepare("SELECT COUNT(*) AS count FROM users WHERE role='customer'").get().count,productCount=db.prepare(`SELECT COUNT(*) AS count FROM products WHERE category IN (${BEAUTY_CATEGORIES.map(()=>'?').join(',')})`).get(...BEAUTY_CATEGORIES).count;
 const activeOrderValue=db.prepare("SELECT COALESCE(SUM(total),0) AS total FROM orders WHERE status!='Cancelled'").get().total;
 res.json({orderCount,customerCount,productCount,activeOrderValue,orderStatusSummary});
});
app.get('/api/admin/orders',auth,admin,(req,res)=>res.json(db.prepare("SELECT o.*,u.name AS customer_name,u.email AS customer_email,sd.phone,sd.tracking_number,sd.delivery_note,(SELECT json_group_array(json_object('name',oi.name,'price',oi.price,'quantity',oi.quantity)) FROM order_items oi WHERE oi.order_id=o.id) AS items FROM orders o JOIN users u ON u.id=o.user_id LEFT JOIN shipping_details sd ON sd.order_id=o.id ORDER BY o.created_at DESC").all().map(o=>({...o,items:JSON.parse(o.items)}))));
app.patch('/api/admin/orders/:id',auth,admin,(req,res)=>{
 const allowed=['Pending','Processing','Shipped','Out for Delivery','Delivered','Cancelled'],status=clean(req.body.status,30),id=Number(req.params.id);
 if(!allowed.includes(status))return res.status(400).json({message:'Choose a valid order status.'});
 const order=db.prepare('SELECT status,inventory_status FROM orders WHERE id=?').get(id);if(!order)return res.status(404).json({message:'Order not found.'});
 if(order.status==='Delivered'&&status==='Cancelled')return res.status(409).json({message:'A delivered order cannot be cancelled.'});
 const nextStatus={Pending:['Processing','Cancelled'],Processing:['Shipped','Cancelled'],Shipped:['Out for Delivery','Cancelled'],'Out for Delivery':['Delivered','Cancelled'],Delivered:[],Cancelled:[]};
 if(status!==order.status&&!nextStatus[order.status]?.includes(status))return res.status(409).json({message:`An order cannot move from ${order.status} to ${status}.`});
 try {
 db.transaction(()=>{
  if(status==='Processing'&&order.status==='Pending'&&order.inventory_status==='reserved'){
   const lines=db.prepare('SELECT product_id,quantity,flash_deal_id,name FROM order_items WHERE order_id=?').all(id);
   for(const line of lines){
    if(line.flash_deal_id){const reservation=db.prepare("SELECT quantity FROM flash_deal_reservations WHERE order_id=? AND product_id=? AND status='reserved'").get(id,line.product_id);const deal=db.prepare('SELECT sold_count,allocated_stock FROM flash_deals WHERE id=?').get(line.flash_deal_id);if(!reservation||reservation.quantity<line.quantity||!deal||deal.sold_count+line.quantity>deal.allocated_stock)throw Object.assign(new Error(`${line.name} no longer has its reserved deal stock.`),{status:409});}
    else {const product=db.prepare('SELECT stock FROM products WHERE id=?').get(line.product_id);if(!product||product.stock<line.quantity)throw Object.assign(new Error(`${line.name} no longer has enough stock.`),{status:409});}
   }
   for(const line of lines){if(line.flash_deal_id){db.prepare('UPDATE flash_deals SET sold_count=sold_count+?,updated_at=CURRENT_TIMESTAMP WHERE id=?').run(line.quantity,line.flash_deal_id);db.prepare("UPDATE flash_deal_reservations SET status='consumed' WHERE order_id=? AND product_id=?").run(id,line.product_id);}else db.prepare('UPDATE products SET stock=stock-? WHERE id=?').run(line.quantity,line.product_id);}
   db.prepare("UPDATE orders SET inventory_status='committed' WHERE id=?").run(id);
  }
  if(status==='Cancelled'&&order.inventory_status==='committed'){
   const lines=db.prepare('SELECT product_id,quantity,flash_deal_id FROM order_items WHERE order_id=?').all(id);
   for(const line of lines){if(line.flash_deal_id){db.prepare('UPDATE flash_deals SET sold_count=MAX(0,sold_count-?),updated_at=CURRENT_TIMESTAMP WHERE id=?').run(line.quantity,line.flash_deal_id);db.prepare("UPDATE flash_deal_reservations SET status='released' WHERE order_id=? AND product_id=?").run(id,line.product_id);}else db.prepare('UPDATE products SET stock=stock+? WHERE id=?').run(line.quantity,line.product_id);}
   db.prepare("UPDATE orders SET inventory_status='released' WHERE id=?").run(id);
  }else if(status==='Cancelled')db.prepare("UPDATE flash_deal_reservations SET status='released' WHERE order_id=? AND status='reserved'").run(id);
  db.prepare("UPDATE orders SET status=?,payment_status=CASE WHEN ?='Cancelled' AND payment_status='unpaid' THEN 'cancelled' ELSE payment_status END WHERE id=?").run(status,status,id);
  if(req.body.trackingNumber!==undefined||req.body.deliveryNote!==undefined)db.prepare("UPDATE shipping_details SET tracking_number=COALESCE(?,tracking_number),delivery_note=COALESCE(?,delivery_note),updated_at=CURRENT_TIMESTAMP WHERE order_id=?").run(req.body.trackingNumber===undefined?null:clean(req.body.trackingNumber,100),req.body.deliveryNote===undefined?null:clean(req.body.deliveryNote,500),id);
 })();
 }catch(error){if(error.status)return res.status(error.status).json({message:error.message});throw error;}
 res.json(db.prepare('SELECT * FROM orders WHERE id=?').get(id));
});
app.patch('/api/admin/orders/:id/shipping',auth,admin,(req,res)=>{const id=Number(req.params.id),order=db.prepare('SELECT status FROM orders WHERE id=?').get(id);if(!order)return res.status(404).json({message:'Order not found.'});if(order.status==='Cancelled')return res.status(409).json({message:'Delivery details cannot be changed for a cancelled order.'});db.prepare("UPDATE shipping_details SET tracking_number=?,delivery_note=?,updated_at=CURRENT_TIMESTAMP WHERE order_id=?").run(clean(req.body.trackingNumber,100),clean(req.body.deliveryNote,500),id);res.json({message:'Delivery information saved.'});});
app.get(/.*/,(req,res,next)=>req.path.startsWith('/api/')?next():res.sendFile(path.join(__dirname,'../frontend/index.html')));
app.use((err,req,res,next)=>{console.error(err);res.status(err.status||500).json({message:err.status?err.message:'Something went wrong. Please try again.'});});
if(require.main===module){if(process.env.NODE_ENV==='production'&&(!process.env.SESSION_SECRET||process.env.SESSION_SECRET.length<32))throw new Error('Set SESSION_SECRET to a private value of at least 32 characters for production.');app.listen(PORT,()=>console.log(`Store ready at http://localhost:${PORT}`));}
module.exports=app;
