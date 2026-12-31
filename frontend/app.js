const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const money = value => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(Number(value) || 0);
const moneyIn = (value,currency='USD') => new Intl.NumberFormat('en-US',{style:'currency',currency}).format(Number(value)||0);
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const state = { products: [], flashDeals: [], adminDeals: [], adminProducts: [], wishlist: [], visible: 12, category: 'All', search: '', sort: 'featured', priceMax: 'all', cart: readCart(), csrfToken: null, user: null, pendingProductId: null, pendingWishId: null, pendingCheckout: false, toastTimer: 0, dealRefreshPending: false };

function readCart() { try { const value = JSON.parse(localStorage.getItem('marketly-cart') || '[]'); return Array.isArray(value) ? value.filter(item => Number.isInteger(Number(item.productId)) && Number(item.productId) > 0 && Number.isInteger(Number(item.quantity)) && Number(item.quantity) > 0).map(item => ({ ...item, productId: Number(item.productId), quantity: Math.min(99, Number(item.quantity)) })) : []; } catch { return []; } }
function saveCart() { localStorage.setItem('marketly-cart', JSON.stringify(state.cart)); renderCart(); if (state.user) api('/api/cart',{method:'PUT',body:JSON.stringify({items:state.cart.map(({productId,quantity})=>({productId,quantity}))})}).catch(error=>toast(error.message,true)); }
function headers() { return {}; }
async function api(url, options = {}) {
  if (['POST','PUT','PATCH','DELETE'].includes(options.method) && !url.includes('/auth/login') && !url.includes('/auth/register')) { if (!state.csrfToken) state.csrfToken = (await fetch('/api/csrf').then(r => r.json())).token; options.headers = { ...(options.headers || {}), 'X-CSRF-Token': state.csrfToken }; }
  const response = await fetch(url, { credentials: 'same-origin', ...options, headers: { 'Content-Type': 'application/json', ...headers(), ...(options.headers || {}) } });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) { if (response.status === 401 && state.user) signOut(false); throw new Error(data.message || 'Something went wrong.'); }
  return data;
}
function toast(message, error = false) { const el = $('#toast'); el.textContent = message; el.classList.toggle('error', error); el.classList.add('show'); clearTimeout(state.toastTimer); state.toastTimer = setTimeout(() => el.classList.remove('show'), 2700); }
function formatRating(product) { return `★ ${Number(product.rating || 0).toFixed(1)} <span>(${Number(product.reviewCount || 0).toLocaleString()})</span>`; }
function discount(product) { return product.flashDeal ? Number(product.flashDeal.discountPercent) : product.compareAtPrice > product.price ? Math.round((1 - product.price / product.compareAtPrice) * 100) : 0; }

async function loadProducts() {
  const query = new URLSearchParams({ sort: state.sort });
  if (state.category !== 'All') query.set('category', state.category);
  if (state.search) query.set('search', state.search);
  $('#productGrid').innerHTML = '<div class="loading">Finding good finds…</div>';
  try {
    state.products = await api(`/api/products?${query}`); if(state.sort==='priceAsc')state.products.sort((a,b)=>a.price-b.price);if(state.sort==='priceDesc')state.products.sort((a,b)=>b.price-a.price); state.visible = 12; renderProducts(); renderDeals(); loadEditorialCollections();
  } catch (error) { $('#productGrid').innerHTML = `<div class="empty-state">${escapeHtml(error.message)}</div>`; }
}

async function loadEditorialCollections() {
  const collections = [
    ['#featuredGrid', 'featured', 4],
    ['#bestsellerGrid', 'rating', 4],
    ['#newArrivalGrid', 'newest', 4]
  ];
  await Promise.all(collections.map(async ([selector, sort, limit]) => {
    const root = $(selector);
    try {
      const products = await api(`/api/products?sort=${sort}`);
      root.innerHTML = products.length
        ? products.slice(0, limit).map((product, index) => card(product, index)).join('')
        : '<div class="empty-state">New pieces are on their way.</div>';
    } catch (error) { root.innerHTML = `<div class="empty-state">${escapeHtml(error.message)}</div>`; }
  }));
  try {
    const products = await api('/api/products?sort=rating');
    const rated = products.filter(product => Number(product.reviewCount) > 0).slice(0, 3);
    $('#reviewsGrid').innerHTML = rated.length ? rated.map(product => `<button class="review-card" data-product="${escapeHtml(product.id)}"><span class="review-stars" aria-label="Rated ${Number(product.rating).toFixed(1)} out of 5">★★★★★</span><strong>${Number(product.rating || 0).toFixed(1)} / 5</strong><p>${escapeHtml(product.name)}</p><small>${Number(product.reviewCount).toLocaleString()} customer ratings</small></button>`).join('') : '<div class="empty-state">Customer ratings will appear here as shoppers review their finds.</div>';
  } catch (error) { $('#reviewsGrid').innerHTML = `<div class="empty-state">${escapeHtml(error.message)}</div>`; }
}

function card(product, index, deal = false) {
  const off = discount(product);
  const canShop = state.user?.role !== 'admin';
  const productBadge=Number(product.availableStock)<=0?'Out of Stock':Number(product.availableStock)<=5?'Limited Stock':product.flashDeal?'Flash Deal':off?'On Sale':product.badge;
  if (deal) return `<article class="deal-card" data-product="${escapeHtml(product.id)}"><img class="deal-image" src="${escapeHtml(product.image)}" alt="${escapeHtml(product.name)}" loading="lazy" /><div class="deal-info"><span class="deal-name">${escapeHtml(product.name)}</span><span class="deal-price">${money(product.price)} <s class="deal-compare">${money(product.compareAtPrice)}</s></span><span class="deal-off">${off}% OFF</span><div class="deal-progress"><span style="width:${Math.min(95, 28 + (index * 17) % 65)}%"></span></div></div></article>`;
  return `<article class="product-card" style="animation-delay:${index * 24}ms">
    <div class="product-image-wrap" data-product="${escapeHtml(product.id)}" role="button" tabindex="0" aria-label="View ${escapeHtml(product.name)}">
      <img class="product-image" src="${escapeHtml(product.image)}" alt="${escapeHtml(product.name)}" loading="lazy" />
      ${productBadge ? `<span class="product-badge ${product.flashDeal?'flash-product-badge':''}">${escapeHtml(productBadge)}${product.flashDeal?` · ${Number(product.flashDeal.discountPercent)}% OFF`:''}</span>` : ''}
      <button class="wish-button ${state.wishlist.some(item=>Number(item.id)===Number(product.id))?'saved':''}" aria-label="Save ${escapeHtml(product.name)}" data-wish="${escapeHtml(product.id)}">${state.wishlist.some(item=>Number(item.id)===Number(product.id))?'♥':'♡'}</button>
      ${canShop ? `<button class="quick-add" data-add="${escapeHtml(product.id)}" ${product.availableStock<=0?'disabled':''}>${product.availableStock<=0?'Temporarily unavailable':'＋ Add to cart'}</button>` : ''}
    </div>
    <div class="product-info"><div class="product-category">${escapeHtml(product.category)}</div><div class="product-name" data-product="${escapeHtml(product.id)}">${escapeHtml(product.name)}</div>
      <div class="product-rating">${formatRating(product)}</div>
      <div class="product-bottom"><span class="product-price">${money(product.price)}${product.compareAtPrice ? `<s class="product-old-price">${money(product.compareAtPrice)}</s>` : ''}</span>${off ? `<span class="discount-tag">${off}% off</span>` : ''}</div>
      <div class="shipping-note">${product.flashDeal?`Only ${Number(product.availableStock)} left at deal price`:'International delivery available'}</div>
    </div>
  </article>`;
}

function renderProducts() {
  const filtered=state.priceMax==='all'?state.products:state.products.filter(product=>Number(product.price)<=Number(state.priceMax));const visible = filtered.slice(0, state.visible);
  $('#productGrid').innerHTML = visible.length ? visible.map((product, index) => card(product, index)).join('') : '<div class="empty-state">No products found. Try a different search or category.</div>';
  $('#loadMore').hidden = state.visible >= filtered.length;
  $('#activeFilterLabel').textContent = `${state.search ? `Results for “${state.search}”` : state.category === 'All' ? 'Showing all categories' : `Showing ${state.category}`} · ${filtered.length} finds`;
  $('#clearFilters').hidden = state.category === 'All' && !state.search && state.priceMax==='all';
  $('#resultsHeading').textContent = state.search ? `Search results` : state.category === 'All' ? 'Popular right now' : state.category;
  $('#resultsSubheading').textContent = state.search ? `Finds matching “${state.search}”.` : 'A few good things our community loves.';
  $$('.category-link').forEach(button => button.classList.toggle('selected', button.dataset.category === state.category));
}

async function renderDeals() {
  try {
    const previousIds=new Set(state.flashDeals.map(product=>String(product.id)));
    state.flashDeals = await api('/api/flash-deals');
    const currentIds=new Set(state.flashDeals.map(product=>String(product.id)));
    if((previousIds.size!==currentIds.size||[...previousIds].some(id=>!currentIds.has(id)))&&!state.dealRefreshPending){state.dealRefreshPending=true;setTimeout(async()=>{await loadProducts();state.dealRefreshPending=false;},0);}
    $('#dealGrid').innerHTML = state.flashDeals.length ? state.flashDeals.map(product => {
      const deal=product.flashDeal,progress=deal.allocatedStock?Math.min(100,((deal.sold+deal.reserved)/deal.allocatedStock)*100):0;
      return `<article class="deal-card live-deal-card" data-product="${escapeHtml(product.id)}"><div class="live-deal-image"><img src="${escapeHtml(product.image)}" alt="${escapeHtml(product.name)}" loading="lazy"/><span>FLASH DEAL</span></div><div class="live-deal-info"><div class="deal-product-category">${escapeHtml(product.category)}</div><h3 class="deal-name">${escapeHtml(product.name)}</h3><p class="deal-description">${escapeHtml(product.description)}</p><div class="live-deal-prices"><strong>${money(deal.discountPrice)}</strong><s>${money(product.regularPrice)}</s><b>${Number(deal.discountPercent)}% OFF</b></div><div class="deal-stock-line"><span>${deal.remaining>0?`${deal.remaining} available now`:'All deal units reserved'}</span><span>${deal.sold+deal.reserved} of ${deal.allocatedStock} claimed</span></div><div class="deal-stock-track"><span style="width:${progress}%"></span></div><div class="deal-card-footer"><span>Ends in <strong data-deal-countdown="${escapeHtml(deal.endAt)}">--d --:--:--</strong></span>${state.user?.role==='admin'?'':`<button class="deal-add" data-add="${escapeHtml(product.id)}" ${deal.remaining<=0?'disabled':''}>${deal.remaining<=0?'Reserved':'Shop deal'}</button>`}</div></div></article>`;
    }).join('') : '<div class="empty-state">No live flash deals right now. Check back soon.</div>';
    updateDealCountdowns();
  } catch(error) { $('#dealGrid').innerHTML=`<div class="empty-state">${escapeHtml(error.message)}</div>`; }
}

function updateDealCountdowns(){
  const now=Date.now(),times=state.flashDeals.map(product=>Date.parse(product.flashDeal?.endAt)).filter(Number.isFinite),nextEnd=times.length?Math.min(...times):0;
  const format=(target)=>{const remaining=Math.max(0,target-now)/1000,days=Math.floor(remaining/86400),hours=Math.floor(remaining%86400/3600),minutes=Math.floor(remaining%3600/60),seconds=Math.floor(remaining%60);return {days:String(days).padStart(2,'0'),hours:String(hours).padStart(2,'0'),minutes:String(minutes).padStart(2,'0'),seconds:String(seconds).padStart(2,'0')};};
  if(nextEnd){const t=format(nextEnd);$('#dealDays').textContent=t.days;$('#dealHours').textContent=t.hours;$('#dealMinutes').textContent=t.minutes;$('#dealSeconds').textContent=t.seconds;$('#dealCountdown').hidden=false;}else $('#dealCountdown').hidden=true;
  $$('[data-deal-countdown]').forEach(el=>{const t=format(Date.parse(el.dataset.dealCountdown));el.textContent=`${t.days}d ${t.hours}:${t.minutes}:${t.seconds}`;});
  if(times.some(time=>time<=now)&&!state.dealRefreshPending){state.dealRefreshPending=true;setTimeout(async()=>{await loadProducts();state.dealRefreshPending=false;},250);}
}

async function addToCart(id, requestedQuantity=1) {
  if (state.user?.role === 'admin') { toast('Admin accounts cannot add items to the cart.', true); return; }
  if (!state.user) {
    state.pendingProductId = id;
    setAuthMode('login');
    openModal('#authModal');
    toast('Sign in to add items to your cart.');
    return;
  }
  let product = state.products.find(item => String(item.id) === String(id)) || state.flashDeals.find(item => String(item.id) === String(id)) || state.adminProducts?.find(item => String(item.id) === String(id));
  if (!product) { try { product=await api(`/api/products/${encodeURIComponent(id)}`); } catch(error) { return toast(error.message,true); } }
  const existing = state.cart.find(item => String(item.productId) === String(id));
  const maxAvailable=Number(product.availableStock??product.stock??0);
  if(maxAvailable<1||Number(existing?.quantity||0)>=maxAvailable)return toast(product.flashDeal?'No flash deal quantity is available right now.':`${product.name} is out of stock.`,true);
  const quantity=Math.max(1,Math.min(99,Math.floor(Number(requestedQuantity)||1)));if(Number(existing?.quantity||0)+quantity>maxAvailable)return toast(`Only ${maxAvailable} available at this price.`,true);
  if (existing) { existing.quantity += quantity;existing.price=product.price;existing.regularPrice=product.regularPrice||product.price;existing.availableStock=maxAvailable;existing.flashDeal=product.flashDeal; }
  else state.cart.push({ productId: Number(id), quantity, name: product.name, price: product.price, regularPrice:product.regularPrice||product.price,compareAtPrice:product.compareAtPrice,image: product.image, category: product.category, stock: product.stock,availableStock:maxAvailable,flashDeal:product.flashDeal });
  saveCart(); toast(`${product.name} added to your cart.`);
}
function changeQuantity(id, delta) { const item = state.cart.find(line => String(line.productId) === String(id)); if (!item) return;const max=Number(item.availableStock??item.stock??99);if(delta>0&&item.quantity>=max)return toast(`Only ${max} available at this price.`,true);item.quantity += delta; if (item.quantity < 1) state.cart = state.cart.filter(line => String(line.productId) !== String(id)); else if (item.quantity > 99) item.quantity = 99; saveCart(); }
function renderCart() {
  const count = state.cart.reduce((sum, item) => sum + item.quantity, 0);
  const total = state.cart.reduce((sum, item) => sum + item.price * item.quantity, 0);
  $('#cartCount').textContent = count > 99 ? '99+' : count; $('#drawerCount').textContent = `(${count} item${count === 1 ? '' : 's'})`;
  const savings=state.cart.reduce((sum,item)=>sum+Math.max(0,Number(item.regularPrice||item.price)-Number(item.price))*item.quantity,0);
  $('#cartSubtotal').textContent = money(total); $('#checkoutTotal').textContent = money(total);$('#cartSavings').hidden=savings<=0;$('#cartSavingsAmount').textContent=money(savings);
  const remaining = Math.max(0, 150 - total); $('#shippingMessage').textContent = remaining ? `You’re ${money(remaining)} away from complimentary standard delivery.` : 'Complimentary standard delivery unlocked.'; $('#shippingProgress').style.width = `${Math.min(100, total / 150 * 100)}%`;
  $('#cartItems').innerHTML = state.cart.map(item => `<div class="cart-line"><img src="${escapeHtml(item.image)}" alt="${escapeHtml(item.name)}" /><div class="cart-line-info"><strong>${escapeHtml(item.name)}</strong><small>${escapeHtml(item.flashDeal?`Flash deal · ${item.availableStock} left`:item.category)}</small><div class="quantity-control"><button data-quantity="${escapeHtml(item.productId)}" data-change="-1" aria-label="Decrease">−</button><span>${item.quantity}</span><button data-quantity="${escapeHtml(item.productId)}" data-change="1" aria-label="Increase" ${item.quantity>=Number(item.availableStock??99)?'disabled':''}>+</button></div></div><div class="cart-line-end"><strong>${money(item.price * item.quantity)}</strong>${item.flashDeal?`<small><s>${money(item.regularPrice)}</s> deal price</small>`:''}<button class="remove-item" data-remove="${escapeHtml(item.productId)}">Remove</button></div></div>`).join('');
  const empty = state.cart.length === 0; $('#emptyCart').classList.toggle('visible', empty); $('#cartItems').style.display = empty ? 'none' : 'block'; $('#cartSummary').style.display = empty ? 'none' : 'block';
}

function closeLayers() { $('#overlay').classList.remove('open'); $('#cartDrawer').classList.remove('open'); $('#cartDrawer').setAttribute('aria-hidden', 'true'); $$('.modal').forEach(modal => modal.classList.remove('open')); document.body.style.overflow = ''; }
async function openCart() { if(state.user){try{state.cart=await api('/api/cart');localStorage.setItem('marketly-cart',JSON.stringify(state.cart));}catch(error){toast(error.message,true);}}renderCart();closeLayers(); $('#overlay').classList.add('open'); $('#cartDrawer').classList.add('open'); $('#cartDrawer').setAttribute('aria-hidden', 'false'); document.body.style.overflow = 'hidden'; }
function openModal(id) { closeLayers(); $('#overlay').classList.add('open'); $(id).classList.add('open'); document.body.style.overflow = 'hidden'; }

async function showProduct(id) {
  try {
    const [product,reviews] = await Promise.all([api(`/api/products/${encodeURIComponent(id)}`),api(`/api/products/${encodeURIComponent(id)}/reviews`)]);
    state.products=[...state.products.filter(item=>String(item.id)!==String(product.id)),product];
    let gallery=[];try{gallery=JSON.parse(product.gallery||'[]');}catch{}const images=[product.image,...gallery].filter(Boolean);
    const cartAction = state.user?.role === 'admin' ? '<p class="admin-cart-note">Administrator accounts can manage the collection.</p>' : `<div class="detail-buy-row"><label>Quantity <input id="detailQuantity" type="number" min="1" max="${Math.max(1,Number(product.availableStock))}" value="1" ${product.availableStock<=0?'disabled':''}/></label><button class="primary-button detail-add" data-add="${escapeHtml(product.id)}" ${product.availableStock<=0?'disabled':''}>${product.availableStock<=0?'Out of stock':'Add to bag'} <span>→</span></button></div>`;
    $('#productDetail').innerHTML = `<div class="product-detail-layout"><div class="detail-gallery"><img class="product-detail-image" id="detailHeroImage" src="${escapeHtml(images[0])}" alt="${escapeHtml(product.name)}" />${images.length>1?`<div class="detail-thumbnails">${images.map((image,index)=>`<button type="button" data-gallery-image="${escapeHtml(image)}" aria-label="View product image ${index+1}"><img src="${escapeHtml(image)}" alt=""/></button>`).join('')}</div>`:''}${product.flashDeal?`<div class="detail-deal-stock">${product.flashDeal.remaining} deal units currently available · ends <time>${new Date(product.flashDeal.endAt).toLocaleString()}</time></div>`:''}</div><div class="product-detail-copy"><span class="section-eyebrow">${product.flashDeal?'⚡ FLASH DEAL · ':''}${escapeHtml(product.category)}${product.badge ? ` · ${escapeHtml(product.badge)}` : ''}</span><div class="detail-title-row"><h2 id="detailName">${escapeHtml(product.name)}</h2><button class="wish-button ${state.wishlist.some(item=>Number(item.id)===Number(product.id))?'saved':''}" data-wish="${product.id}" aria-label="Save ${escapeHtml(product.name)}">${state.wishlist.some(item=>Number(item.id)===Number(product.id))?'♥':'♡'}</button></div><div class="detail-rating">${formatRating(product)}</div><div class="detail-price">${money(product.price)}${product.compareAtPrice ? ` <s>${money(product.compareAtPrice)}</s>` : ''}${product.flashDeal?` <b class="detail-discount">${Number(product.flashDeal.discountPercent)}% off</b>`:''}</div><p class="detail-description">${escapeHtml(product.description)}</p><div class="detail-stock">${product.flashDeal?`${Number(product.availableStock)} deal units currently available`:`${Number(product.availableStock)} available`} · International delivery available</div>${cartAction}<section class="detail-reviews"><h3>Client notes</h3>${reviews.length?reviews.map(review=>`<article class="detail-review"><strong>${'★'.repeat(review.rating)}${'☆'.repeat(5-review.rating)}</strong><p>${escapeHtml(review.review)}</p><small>${escapeHtml(review.customer_name)} · ${new Date(review.created_at).toLocaleDateString()}</small></article>`).join(''):'<p>No client notes yet.</p>'}${state.user?.role==='customer'?`<form id="reviewForm" data-review-product="${product.id}"><label>Leave a verified review<select name="rating" required><option value="5">5 stars</option><option value="4">4 stars</option><option value="3">3 stars</option><option value="2">2 stars</option><option value="1">1 star</option></select></label><textarea name="review" minlength="5" maxlength="1000" placeholder="Share your experience" required></textarea><button class="secondary-button" type="submit">Submit review</button><small id="reviewMessage"></small></form>`:'<p>Sign in as a customer to leave a review after purchase.</p>'}</section></div></div>`;
    const related=await api(`/api/products?category=${encodeURIComponent(product.category)}&sort=rating`),picks=related.filter(item=>Number(item.id)!==Number(product.id)).slice(0,3);if(picks.length)$('#productDetail').insertAdjacentHTML('beforeend',`<section class="related-products"><span class="section-eyebrow">COMPLETE THE EDIT</span><h3>Pieces to pair</h3><div class="product-grid">${picks.map((item,index)=>card(item,index)).join('')}</div></section>`);
    openModal('#productModal');
  } catch (error) { toast(error.message, true); }
}

function setAuthMode(mode) {
  state.authMode = mode; $$('.auth-tabs button').forEach(button => button.classList.toggle('active', button.dataset.authMode === mode));
  $('.name-field').classList.toggle('hidden', mode !== 'register'); $('input[name="name"]', $('#authForm')).required = mode === 'register';
  $('input[name="password"]', $('#authForm')).autocomplete = mode === 'register' ? 'new-password' : 'current-password';
  $('#authTitle').innerHTML = mode === 'register' ? 'Create your <em>account.</em>' : 'Welcome <em>back.</em>';
  $('button[type="submit"]', $('#authForm')).innerHTML = mode === 'register' ? 'Create account <span>→</span>' : 'Sign in <span>→</span>'; $('#authMessage').textContent = '';
}
function syncAccount() { $('#accountGreeting').textContent = state.user ? `Hi, ${state.user.name.split(' ')[0]}` : 'Hello, sign in'; $('#accountButton').setAttribute('aria-label', state.user ? `Account: ${state.user.name}` : 'Sign in'); }
async function signOut(notify = true) { const wasSignedIn=Boolean(state.user); const wasAdmin=state.user?.role==='admin'; state.user=null;state.wishlist=[]; syncAccount(); if(wasSignedIn) { try { await api('/api/auth/logout', {method:'POST'}); } catch {} } state.csrfToken = null; if (notify) { closeLayers(); toast('Signed out. See you next time!'); } if(wasAdmin) await loadProducts(); }

async function showAccount() {
  if (!state.user) { setAuthMode('login'); $('#authForm').reset(); openModal('#authModal'); return; }
  try {
    state.user = await api('/api/auth/me'); syncAccount(); $('#accountName').textContent = `${state.user.name.split(' ')[0]}.`;$('#profileForm').elements.name.value=state.user.name;$('#profileForm').elements.email.value=state.user.email;$$('.account-panel').forEach((panel,index)=>panel.classList.toggle('hidden',state.user.role==='admin'&&index<3));
    $('#adminButton').classList.toggle('hidden', state.user.role !== 'admin');
    $('#ordersList').innerHTML = '<div class="empty-orders">Loading your orders…</div>'; openModal('#accountModal');
    const [orders,addresses] = await Promise.all([api('/api/orders'),state.user.role==='admin'?Promise.resolve([]):api('/api/addresses')]);if(state.user.role!=='admin')renderAddresses(addresses);
    $('#ordersList').innerHTML = orders.length ? orders.map(order => `<article class="order-card"><div><strong>Order ${escapeHtml(order.order_number||`#${String(order.id).padStart(7,'0')}`)} · ${moneyIn(order.total,order.currency||'USD')}</strong><small>${new Date(order.created_at).toLocaleDateString()} · Deliver to ${escapeHtml(order.address_name)}, ${escapeHtml(order.address_line1)}, ${escapeHtml(order.address_city)}, ${escapeHtml(order.address_country)} · ${escapeHtml(order.shipping_method||'standard')} delivery${order.tracking_number?` · Tracking ${escapeHtml(order.tracking_number)}`:''}</small><small>${order.items.map(item => `${escapeHtml(item.name)} × ${item.quantity}`).join(', ')}</small></div><span class="order-status">${escapeHtml(order.status)}</span></article>`).join('') : '<div class="empty-orders">No orders yet. Your next good find is waiting.</div>';
  } catch (error) { signOut(false); toast(error.message, true); }
}

async function loadWishlist(){if(!state.user||state.user.role!=='customer'){state.wishlist=[];return;}try{state.wishlist=await api('/api/wishlist');renderWishlist();}catch(error){toast(error.message,true);}}
function renderWishlist(){const root=$('#wishlistGrid');if(!root)return;root.innerHTML=state.wishlist.length?state.wishlist.map((product,index)=>card(product,index)).join(''):'<div class="empty-state">Your private edit is waiting to be curated.</div>';}
async function toggleWishlist(id){if(!state.user){state.pendingWishId=Number(id);setAuthMode('login');openModal('#authModal');toast('Sign in to save pieces to your wishlist.');return;}if(state.user.role==='admin')return toast('Wishlist is for customer accounts.',true);const exists=state.wishlist.some(item=>Number(item.id)===Number(id));try{if(exists){await api(`/api/wishlist/${encodeURIComponent(id)}`,{method:'DELETE'});state.wishlist=state.wishlist.filter(item=>Number(item.id)!==Number(id));}else{await api(`/api/wishlist/${encodeURIComponent(id)}`,{method:'POST',body:'{}'});const product=await api(`/api/products/${encodeURIComponent(id)}`);state.wishlist.unshift(product);}renderProducts();renderWishlist();const detailWish=$(`#productDetail [data-wish="${id}"]`);if(detailWish){detailWish.classList.toggle('saved',!exists);detailWish.textContent=exists?'♡':'♥';}toast(exists?'Removed from your wishlist.':'Saved to your wishlist.');}catch(error){toast(error.message,true);}}
function renderAddresses(addresses){$('#addressList').innerHTML=addresses.length?addresses.map(address=>`<article class="saved-address"><div><strong>${escapeHtml(address.label)}</strong><small>${escapeHtml(address.name)} · ${escapeHtml(address.phone)}<br>${escapeHtml(address.line1)}, ${escapeHtml(address.city)} ${escapeHtml(address.postal_code)}, ${escapeHtml(address.country)}</small></div><button type="button" data-use-address="${address.id}">Use at checkout</button><button type="button" data-delete-address="${address.id}">Remove</button></article>`).join(''):'<p class="empty-orders">No saved addresses yet.</p>';}

async function checkout() {
  if (!state.cart.length) return;
  if (!state.user) { state.pendingCheckout = true; setAuthMode('login'); openModal('#authModal'); toast('Sign in to finish your order.'); return; }
  try { state.user = await api('/api/auth/me'); const form=$('#checkoutForm');form.elements.name.value=state.user.name;form.elements.email.value=state.user.email;$('#checkoutMessage').textContent='';openModal('#checkoutModal');await updateCheckoutQuote(); }
  catch { setAuthMode('login'); openModal('#authModal'); }
}

async function updateCheckoutQuote(){
 const form=$('#checkoutForm');
 $('#checkoutSubtotal').textContent='—';$('#checkoutDiscountRow').hidden=true;$('#checkoutDiscount').textContent='—';$('#checkoutCharges').textContent='—';$('#checkoutTotal').textContent='—';$('#checkoutCurrency').textContent='USD';
 try{const quote=await api(`/api/checkout/quote?shippingMethod=${encodeURIComponent(form.elements.shippingMethod.value||'standard')}`);$('#checkoutSubtotal').textContent=moneyIn(quote.subtotal,quote.currency);$('#checkoutDiscountRow').hidden=Number(quote.discount)<=0;$('#checkoutDiscount').textContent=`−${moneyIn(quote.discount,quote.currency)}`;$('#checkoutCharges').textContent=moneyIn(quote.shipping+quote.tax,quote.currency);$('#checkoutTotal').textContent=moneyIn(quote.total,quote.currency);$('#checkoutCurrency').textContent=quote.currency;$('#checkoutMessage').textContent='';}catch(error){$('#checkoutMessage').textContent=error.message;}
}

async function openAdmin() {
  if (!state.user || state.user.role !== 'admin') return toast('Administrator access required.', true);
  $('#adminForm').reset(); $('#adminForm').elements.id.value = ''; updateAdminImagePreview(); $('#cancelEdit').classList.add('hidden'); $('#adminMessage').textContent = '';
  openModal('#adminModal'); await loadAdminProducts(); await Promise.all([loadAdminOrders(),loadAdminReport(),loadAdminFlashDeals(),loadAdminCustomers()]);
}
async function loadAdminReport(){try{const r=await api('/api/admin/reports');$('#adminReport').innerHTML=`<div><strong>${r.orderCount}</strong><span>Total orders</span></div><div><strong>${r.customerCount}</strong><span>Customers</span></div><div><strong>${r.productCount}</strong><span>Products</span></div><div><strong>${money(r.activeOrderValue)}</strong><span>Active order value</span></div>${r.orderStatusSummary.map(x=>`<div><strong>${x.count}</strong><span>${escapeHtml(x.status)} orders</span></div>`).join('')}`;}catch(e){$('#adminReport').textContent=e.message;}}
async function loadAdminCustomers(){try{const customers=await api('/api/admin/customers');$('#adminCustomerList').innerHTML=customers.length?customers.map(customer=>`<div class="admin-row"><div><strong>${escapeHtml(customer.name)} · ${escapeHtml(customer.email)}</strong><small>${customer.order_count} orders · ${money(customer.order_total)} order value · Joined ${new Date(customer.created_at).toLocaleDateString()}</small></div></div>`).join(''):'<p>No customer accounts yet.</p>';}catch(error){$('#adminCustomerList').textContent=error.message;}}
async function loadAdminOrders() { try { const orders=await api('/api/admin/orders');const statuses=['Pending','Processing','Shipped','Out for Delivery','Delivered','Cancelled'];$('#adminOrderList').innerHTML=orders.length?orders.map(o=>`<div class="admin-row order-admin-row"><div><strong>${escapeHtml(o.order_number||`#${o.id}`)} · ${escapeHtml(o.customer_name)} (${escapeHtml(o.customer_email)}) · ${moneyIn(o.total,o.currency||'USD')}</strong><small>${escapeHtml(o.created_at)} · ${escapeHtml(o.address_city)}, ${escapeHtml(o.address_country)} · ${escapeHtml(o.phone||'')}</small><small>${o.items.map(item=>`${escapeHtml(item.name)} × ${item.quantity}`).join(', ')}</small><div class="admin-shipping-edit"><input data-tracking-input="${o.id}" aria-label="Tracking number" placeholder="Tracking number" value="${escapeHtml(o.tracking_number||'')}"/><input data-delivery-note="${o.id}" aria-label="Delivery note" placeholder="Delivery note" value="${escapeHtml(o.delivery_note||'')}"/><button data-save-shipping="${o.id}">Save delivery info</button></div></div><div class="admin-order-controls"><select data-order-status="${o.id}">${statuses.map(status=>`<option ${o.status===status?'selected':''}>${status}</option>`).join('')}</select></div></div>`).join(''):'<p>No customer orders yet.</p>'; } catch(e) { $('#adminOrderList').textContent=e.message; } }
async function loadAdminProducts() {
  try {
    state.adminProducts = await api('/api/admin/products'); $('#adminProductCount').textContent = `(${state.adminProducts.length})`;
    const selected=$('#flashDealProduct').value;$('#flashDealProduct').innerHTML='<option value="">Choose a product</option>'+state.adminProducts.map(product=>`<option value="${product.id}">${escapeHtml(product.name)} · ${money(product.price)}</option>`).join('');$('#flashDealProduct').value=selected;
    $('#adminProductList').innerHTML = state.adminProducts.map(product => `<div class="admin-row"><img src="${escapeHtml(product.image)}" alt="" /><div><strong>${escapeHtml(product.name)}</strong><small>${escapeHtml(product.category)} · ${money(product.price)} · ${product.stock} in stock</small></div><button data-edit-product="${escapeHtml(product.id)}">Edit</button><button class="delete-product" data-delete-product="${escapeHtml(product.id)}">Delete</button></div>`).join('');
  } catch (error) { $('#adminProductList').innerHTML = `<div class="empty-orders">${escapeHtml(error.message)}</div>`; }
}
async function loadAdminFlashDeals(){try{state.adminDeals=await api('/api/admin/flash-deals');$('#adminFlashDealList').innerHTML=state.adminDeals.length?state.adminDeals.map(deal=>`<article class="admin-flash-deal"><div><strong>${escapeHtml(deal.name)} · ${Number(deal.discount_percent)}% off</strong><small>${escapeHtml(deal.status)} · ${money(deal.discount_price)} from ${money(deal.regular_price)} · ${deal.sold_count} sold, ${deal.reserved} reserved, ${deal.remaining} available · ${escapeHtml(new Date(deal.start_at).toLocaleString())} – ${escapeHtml(new Date(deal.end_at).toLocaleString())}</small></div><button type="button" data-edit-flash-deal="${deal.id}">Edit</button>${deal.enabled?`<button type="button" data-disable-flash-deal="${deal.id}">Deactivate</button>`:''}</article>`).join(''):'<p>No flash deals scheduled yet.</p>';}catch(error){$('#adminFlashDealList').innerHTML=`<p>${escapeHtml(error.message)}</p>`;}}
function localDateTime(iso){const date=new Date(iso);return new Date(date.getTime()-date.getTimezoneOffset()*60000).toISOString().slice(0,16);}
function syncDealPriceFromPercent(){const form=$('#flashDealForm'),product=state.adminProducts.find(item=>String(item.id)===form.elements.productId.value),percent=Number(form.elements.discountPercent.value);if(product&&percent>0&&percent<100)form.elements.discountPrice.value=(product.price*(1-percent/100)).toFixed(2);}
function syncDealPercentFromPrice(){const form=$('#flashDealForm'),product=state.adminProducts.find(item=>String(item.id)===form.elements.productId.value),price=Number(form.elements.discountPrice.value);if(product&&price>0&&price<product.price)form.elements.discountPercent.value=((1-price/product.price)*100).toFixed(2);}
function editFlashDeal(id){const deal=state.adminDeals.find(item=>String(item.id)===String(id));if(!deal)return;const form=$('#flashDealForm');form.elements.dealId.value=deal.id;form.elements.productId.value=deal.product_id;form.elements.productId.disabled=true;form.elements.discountPercent.value=deal.discount_percent;form.elements.discountPrice.value=deal.discount_price;form.elements.startAt.value=localDateTime(deal.start_at);form.elements.endAt.value=localDateTime(deal.end_at);form.elements.allocatedStock.value=deal.allocated_stock;$('#cancelFlashDealEdit').classList.remove('hidden');form.scrollIntoView({behavior:'smooth',block:'center'});}
function resetFlashDealForm(){const form=$('#flashDealForm');form.reset();form.elements.dealId.value='';form.elements.productId.disabled=false;$('#cancelFlashDealEdit').classList.add('hidden');$('#flashDealMessage').textContent='';}
function editProduct(id) {
  const product = state.adminProducts.find(item => String(item.id) === String(id)); if (!product) return;
  const form = $('#adminForm');let gallery='';try{gallery=JSON.parse(product.gallery||'[]').join(', ');}catch{} for (const key of ['id', 'name', 'category', 'image', 'gallery', 'description', 'price', 'compareAtPrice', 'stock', 'badge']) form.elements[key].value = key === 'id' ? product.id : (key==='gallery'?gallery:(product[key] ?? ''));
  form.elements.featured.checked = product.featured; updateAdminImagePreview(); $('#cancelEdit').classList.remove('hidden'); form.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function updateAdminImagePreview() {
  const input = $('#adminForm').elements.image, preview = $('#adminImagePreview'), image = $('#adminImagePreviewImg'), hint = $('#adminImageHint');
  const value = input.value.trim();
  let source = '';
  try { const url = new URL(value); if (['http:', 'https:'].includes(url.protocol)) source = url.href; } catch {}
  if (!source && value && !value.includes('\\')) {
    const relativePath = value.replace(/^\/+/, '');
    if (relativePath && !relativePath.split('/').includes('..')) source = `/${relativePath.split('/').map(encodeURIComponent).join('/')}`;
  }
  image.onload = () => { image.hidden = false; hint.textContent = 'Live product image preview'; };
  image.onerror = () => { image.hidden = true; hint.textContent = 'Could not load this image. Check the URL.'; };
  preview.classList.toggle('has-image', Boolean(source));
  image.hidden = true;
  if (!source) { image.removeAttribute('src'); hint.textContent = 'Enter an image URL or a file path from the frontend folder.'; return; }
  hint.textContent = 'Loading image preview…';
  image.src = source;
}

function normalizeProductImage(value) {
  const image = String(value || '').trim();
  try { const url = new URL(image); if (['http:', 'https:'].includes(url.protocol)) return url.href; } catch {}
  const relativePath = image.replace(/^\/+/, '');
  return relativePath && !relativePath.includes('\\') && !relativePath.split('/').includes('..')
    ? `/${relativePath.split('/').map(encodeURIComponent).join('/')}`
    : '';
}

document.addEventListener('change', event => { const status=event.target.closest('[data-order-status]'); if(status) api(`/api/admin/orders/${status.dataset.orderStatus}`,{method:'PATCH',body:JSON.stringify({status:status.value})}).then(()=>{toast('Order status updated.');loadAdminOrders();}).catch(e=>toast(e.message,true)); });
$('#productGrid').addEventListener('click', event => {
  const add = event.target.closest('[data-add]'); if (add) { event.stopPropagation(); addToCart(add.dataset.add); return; }
  const wish = event.target.closest('[data-wish]'); if (wish) { event.stopPropagation(); toggleWishlist(wish.dataset.wish); return; }
  const product = event.target.closest('[data-product]'); if (product) showProduct(product.dataset.product);
});
$('#productGrid').addEventListener('keydown', event => { if ((event.key === 'Enter' || event.key === ' ') && event.target.matches('[data-product]')) { event.preventDefault(); showProduct(event.target.dataset.product); } });
$('#dealGrid').addEventListener('click', event => { if(event.target.closest('[data-add]'))return;const deal = event.target.closest('[data-product]'); if (deal) showProduct(deal.dataset.product); });
['#featuredGrid', '#bestsellerGrid', '#newArrivalGrid', '#reviewsGrid'].forEach(selector => $(selector).addEventListener('click', event => {
  const add = event.target.closest('[data-add]');
  if (add) { event.stopPropagation(); addToCart(add.dataset.add); return; }
  const wish = event.target.closest('[data-wish]');
  if (wish) { event.stopPropagation(); toggleWishlist(wish.dataset.wish); return; }
  const product = event.target.closest('[data-product]');
  if (product) showProduct(product.dataset.product);
}));
document.addEventListener('click', event => {
  const wish=event.target.closest('[data-wish]');if(wish&&!wish.closest('#productGrid')&&!wish.closest('#featuredGrid')&&!wish.closest('#bestsellerGrid')&&!wish.closest('#newArrivalGrid')&&!wish.closest('#reviewsGrid')&&!wish.closest('#wishlistGrid')){event.stopPropagation();toggleWishlist(wish.dataset.wish);return;}
  const add = event.target.closest('[data-add]'); if (add && !$('#productGrid').contains(add)) {addToCart(add.dataset.add,Number(add.closest('.detail-buy-row')?.querySelector('#detailQuantity')?.value||1));return;}
  const galleryImage=event.target.closest('[data-gallery-image]');if(galleryImage){$('#detailHeroImage').src=galleryImage.dataset.galleryImage;$$('[data-gallery-image]').forEach(button=>button.classList.toggle('selected',button===galleryImage));}
  const related=event.target.closest('#productDetail [data-product]');if(related){showProduct(related.dataset.product);}
  const quantity = event.target.closest('[data-quantity]'); if (quantity) changeQuantity(quantity.dataset.quantity, Number(quantity.dataset.change));
  const remove = event.target.closest('[data-remove]'); if (remove) { state.cart = state.cart.filter(item => String(item.productId) !== String(remove.dataset.remove)); saveCart(); }
  const deleteAddress=event.target.closest('[data-delete-address]');if(deleteAddress)api(`/api/addresses/${encodeURIComponent(deleteAddress.dataset.deleteAddress)}`,{method:'DELETE'}).then(async()=>renderAddresses(await api('/api/addresses'))).catch(error=>toast(error.message,true));
  const useAddress=event.target.closest('[data-use-address]');if(useAddress){api('/api/addresses').then(addresses=>{const address=addresses.find(item=>String(item.id)===useAddress.dataset.useAddress);if(!address)return;const form=$('#checkoutForm');form.elements.name.value=address.name;form.elements.phone.value=address.phone;form.elements.line1.value=address.line1;form.elements.city.value=address.city;form.elements.postalCode.value=address.postal_code;form.elements.country.value=address.country;closeLayers();openModal('#checkoutModal');updateCheckoutQuote();}).catch(error=>toast(error.message,true));}
  const edit = event.target.closest('[data-edit-product]'); if (edit) editProduct(edit.dataset.editProduct);
  const editDeal = event.target.closest('[data-edit-flash-deal]'); if (editDeal) editFlashDeal(editDeal.dataset.editFlashDeal);
  const disableDeal = event.target.closest('[data-disable-flash-deal]'); if (disableDeal) api(`/api/admin/flash-deals/${encodeURIComponent(disableDeal.dataset.disableFlashDeal)}`,{method:'DELETE'}).then(async result=>{toast(result.message);resetFlashDealForm();await loadAdminFlashDeals();await loadProducts();}).catch(error=>toast(error.message,true));
  const removeProduct = event.target.closest('[data-delete-product]'); if (removeProduct) deleteProduct(removeProduct.dataset.deleteProduct);
  const saveShipping=event.target.closest('[data-save-shipping]');if(saveShipping){const id=saveShipping.dataset.saveShipping;api(`/api/admin/orders/${id}/shipping`,{method:'PATCH',body:JSON.stringify({trackingNumber:$(`[data-tracking-input="${id}"]`).value,deliveryNote:$(`[data-delivery-note="${id}"]`).value})}).then(r=>toast(r.message)).catch(e=>toast(e.message,true));}
});

$('#searchForm').addEventListener('submit', event => { event.preventDefault(); state.search = $('#searchInput').value.trim(); state.category = 'All'; loadProducts(); $('#products').scrollIntoView({ behavior: 'smooth' }); });
let searchTimer;
$('#searchInput').addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(() => { state.search = $('#searchInput').value.trim(); loadProducts(); }, 300); });
$$('.category-link').forEach(button => button.addEventListener('click', async () => {
  state.category = button.dataset.category;
  state.search = '';
  $('#searchInput').value = '';
  $('#categorySidebar').classList.remove('open');
  if (innerWidth < 720) $('#overlay').classList.remove('open');
  await loadProducts();
  $('#products').scrollIntoView({ behavior: 'smooth', block: 'start' });
}));
$$('[data-promo-category]').forEach(button => button.addEventListener('click', () => { state.category = button.dataset.promoCategory; state.search = ''; $('#searchInput').value = ''; loadProducts(); $('#products').scrollIntoView({ behavior: 'smooth' }); }));
$('#sortSelect').addEventListener('change', event => { state.sort = event.target.value; loadProducts(); });
$('#clearFilters').addEventListener('click', () => { state.category = 'All'; state.search = '';state.priceMax='all'; $('#priceFilter').value='all'; $('#searchInput').value = ''; $('#sortSelect').value = 'featured'; state.sort = 'featured'; loadProducts(); });
$('#priceFilter').addEventListener('change',event=>{state.priceMax=event.target.value;state.visible=12;renderProducts();});
$('#loadMore').addEventListener('click', () => { state.visible += 12; renderProducts(); });
$('#cartButton').addEventListener('click', openCart); $('#accountButton').addEventListener('click', showAccount);
$('#wishlistButton').addEventListener('click',async()=>{if(!state.user){setAuthMode('login');openModal('#authModal');return;}await loadWishlist();renderWishlist();openModal('#wishlistModal');});
$('#wishlistGrid').addEventListener('click',event=>{const wish=event.target.closest('[data-wish]');if(wish){event.stopPropagation();toggleWishlist(wish.dataset.wish);return;}const product=event.target.closest('[data-product]');if(product)showProduct(product.dataset.product);});
$('#overlay').addEventListener('click', () => { closeLayers(); $('#categorySidebar').classList.remove('open'); }); $$('[data-close]').forEach(button => button.addEventListener('click', closeLayers));
$('#checkoutButton').addEventListener('click', checkout); $('#signOutButton').addEventListener('click', () => signOut(true)); $('#adminButton').addEventListener('click', openAdmin);
$('#mobileMenu').addEventListener('click', () => { $('#categorySidebar').classList.add('open'); $('#overlay').classList.add('open'); }); $('#closeSidebar').addEventListener('click', () => { $('#categorySidebar').classList.remove('open'); $('#overlay').classList.remove('open'); });
$('#sidebarJoin').addEventListener('click', () => { setAuthMode('register'); $('#authForm').reset(); openModal('#authModal'); });
$('#newsletterForm').addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.currentTarget, button = $('button[type="submit"]', form), message = $('#newsletterMessage');
  button.disabled = true; message.textContent = 'Adding you to the list…';
  try {
    const result = await api('/api/newsletter', { method: 'POST', body: JSON.stringify({ email: form.elements.email.value.trim() }) });
    message.textContent = result.message; form.reset(); toast('You’re on the list.');
  } catch (error) { message.textContent = error.message; toast(error.message, true); }
  finally { button.disabled = false; }
});
$$('[data-auth-mode]').forEach(button => button.addEventListener('click', () => setAuthMode(button.dataset.authMode)));

$('#authForm').addEventListener('submit', async event => {
  event.preventDefault(); const values = new FormData(event.currentTarget); const body = { email: values.get('email'), password: values.get('password') };
  if (state.authMode === 'register') body.name = values.get('name');
  const submit = $('button[type="submit"]', event.currentTarget); submit.disabled = true; $('#authMessage').textContent = '';
  try {
    const result = await api(`/api/auth/${state.authMode}`, { method: 'POST', body: JSON.stringify(body), headers: {} });
    state.user = result.user; state.csrfToken = result.csrfToken;
    if (state.user.role === 'admin') { state.cart=[]; localStorage.setItem('marketly-cart','[]'); renderCart(); state.pendingProductId=null; state.pendingCheckout=false; }
    else { try { const saved=await api('/api/cart'); const merged=new Map(); [...saved,...state.cart].forEach(item=>{const id=Number(item.productId); const prev=merged.get(id); merged.set(id,{...prev,...item,productId:id,quantity:Math.min(99,(prev?.quantity||0)+item.quantity)});}); state.cart=[...merged.values()]; saveCart(); } catch {} }
    syncAccount();if(state.user.role==='customer')await loadWishlist(); await loadProducts(); closeLayers(); toast(`Welcome, ${result.user.name.split(' ')[0]}!`);
    if (state.user.role !== 'admin' && state.pendingProductId !== null) { const id=state.pendingProductId; state.pendingProductId=null; addToCart(id); }
    if(state.user.role==='customer'&&state.pendingWishId!==null){const id=state.pendingWishId;state.pendingWishId=null;await toggleWishlist(id);}
    if (state.pendingCheckout) { state.pendingCheckout=false; setTimeout(checkout,300); }
  } catch (error) { $('#authMessage').textContent = error.message; }
  finally { submit.disabled = false; }
});

$('#checkoutForm').addEventListener('submit', async event => {
  event.preventDefault(); const form = new FormData(event.currentTarget); const address = Object.fromEntries(['name', 'line1', 'city', 'postalCode', 'country', 'phone'].map(key => [key, form.get(key)]));
  const button = $('button[type="submit"]', event.currentTarget); button.disabled = true; $('#checkoutMessage').textContent = 'Placing your order…';
  try {
    const order = await api('/api/orders', { method: 'POST', headers:{'Idempotency-Key':crypto.randomUUID()}, body: JSON.stringify({ address,shippingMethod:form.get('shippingMethod') }) });
    state.cart=[];localStorage.setItem('marketly-cart','[]');renderCart();form.reset();closeLayers();toast(`Order ${order.orderNumber} placed. Status: Pending.`);await showAccount();
  } catch (error) { $('#checkoutMessage').textContent = error.message; }
  finally { button.disabled = false; }
});
$('#checkoutForm').elements.shippingMethod.addEventListener('change',updateCheckoutQuote);
document.addEventListener('submit',async event=>{if(event.target.id!=='reviewForm')return;event.preventDefault();const form=event.target;try{const result=await api(`/api/products/${form.dataset.reviewProduct}/reviews`,{method:'POST',body:JSON.stringify({rating:form.elements.rating.value,review:form.elements.review.value})});$('#reviewMessage').textContent=result.message;await showProduct(form.dataset.reviewProduct);}catch(error){$('#reviewMessage').textContent=error.message;}});

$('#profileForm').addEventListener('submit',async event=>{event.preventDefault();const form=event.currentTarget;try{state.user=await api('/api/profile',{method:'PUT',body:JSON.stringify({name:form.elements.name.value,email:form.elements.email.value})});syncAccount();$('#accountName').textContent=`${state.user.name.split(' ')[0]}.`;$('#profileMessage').textContent='Profile saved.';}catch(error){$('#profileMessage').textContent=error.message;}});
$('#passwordForm').addEventListener('submit',async event=>{event.preventDefault();const form=event.currentTarget;try{const result=await api('/api/profile/password',{method:'POST',body:JSON.stringify({currentPassword:form.elements.currentPassword.value,newPassword:form.elements.newPassword.value})});$('#passwordMessage').textContent=result.message;form.reset();}catch(error){$('#passwordMessage').textContent=error.message;}});
$('#addressForm').addEventListener('submit',async event=>{event.preventDefault();const form=event.currentTarget;try{const body=Object.fromEntries(new FormData(form));await api('/api/addresses',{method:'POST',body:JSON.stringify(body)});renderAddresses(await api('/api/addresses'));form.reset();$('#addressMessage').textContent='Address saved.';}catch(error){$('#addressMessage').textContent=error.message;}});

$('#flashDealProduct').addEventListener('change',syncDealPriceFromPercent);
$('#flashDealForm').elements.discountPercent.addEventListener('input',syncDealPriceFromPercent);
$('#flashDealForm').elements.discountPrice.addEventListener('input',syncDealPercentFromPrice);
$('#cancelFlashDealEdit').addEventListener('click',resetFlashDealForm);
$('#flashDealForm').addEventListener('submit',async event=>{
 event.preventDefault();const form=event.currentTarget,productId=form.elements.productId.value;
 const body={discountPercent:form.elements.discountPercent.value,discountPrice:form.elements.discountPrice.value,startAt:new Date(form.elements.startAt.value).toISOString(),endAt:new Date(form.elements.endAt.value).toISOString(),allocatedStock:form.elements.allocatedStock.value};
 const submit=form.querySelector('button[type="submit"]');submit.disabled=true;$('#flashDealMessage').textContent='';
 try{const result=await api(`/api/admin/flash-deals/${encodeURIComponent(productId)}`,{method:'PUT',body:JSON.stringify(body)});$('#flashDealMessage').textContent=result.message;resetFlashDealForm();await Promise.all([loadAdminFlashDeals(),loadProducts()]);toast(result.message);}
 catch(error){$('#flashDealMessage').textContent=error.message;}
 finally{submit.disabled=false;}
});

$('#adminForm').addEventListener('submit', async event => {
  event.preventDefault(); const form = event.currentTarget; const values = new FormData(form); const id = values.get('id');
  const body = Object.fromEntries(['name', 'category', 'image', 'gallery', 'description', 'price', 'compareAtPrice', 'stock', 'badge'].map(key => [key, values.get(key)])); body.image = normalizeProductImage(body.image); body.gallery=String(body.gallery||'').split(',').map(normalizeProductImage).filter(Boolean).join(','); body.featured = form.elements.featured.checked;
  const submit = $('button[type="submit"]', form); submit.disabled = true; $('#adminMessage').textContent = '';
  try { await api(id ? `/api/admin/products/${encodeURIComponent(id)}` : '/api/admin/products', { method: id ? 'PUT' : 'POST', body: JSON.stringify(body) }); form.reset(); form.elements.id.value = ''; updateAdminImagePreview(); $('#cancelEdit').classList.add('hidden'); await loadAdminProducts(); await loadAdminOrders(); await loadProducts(); toast(id ? 'Product updated.' : 'Product added to the marketplace.'); }
  catch (error) { $('#adminMessage').textContent = error.message; }
  finally { submit.disabled = false; }
});
$('#adminForm').elements.image.addEventListener('input', updateAdminImagePreview);
$('#adminForm').elements.image.addEventListener('change', updateAdminImagePreview);
$('#productImageFile').addEventListener('change', async event => {
  const file = event.currentTarget.files[0];
  if (!file) return;
  const message = $('#uploadImageMessage'), image = $('#adminImagePreviewImg');
  const allowedTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
  if (!allowedTypes.includes(file.type)) { message.textContent = 'Choose a JPEG, PNG, WebP, or GIF photo.'; return; }
  if (file.size > 5 * 1024 * 1024) { message.textContent = 'This photo is larger than 5 MB. Choose a smaller image.'; return; }
  image.src = URL.createObjectURL(file); image.hidden = false; $('#adminImagePreview').classList.add('has-image');
  $('#adminImageHint').textContent = 'Preview from your device';
  message.textContent = 'Uploading your photo…';
  const saveButton = $('#adminForm button[type="submit"]'); saveButton.disabled = true;
  try {
    const data = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error('Could not read this photo. Please choose it again.'));
      reader.readAsDataURL(file);
    });
    const result = await api('/api/admin/uploads', { method: 'POST', body: JSON.stringify({ data }) });
    $('#adminForm').elements.image.value = result.image;
    updateAdminImagePreview();
    message.textContent = 'Photo uploaded. Save the product to add it to your store.';
  } catch (error) { message.textContent = error.message; }
  finally { saveButton.disabled = false; }
});
$('#cancelEdit').addEventListener('click', () => { $('#adminForm').reset(); $('#adminForm').elements.id.value = ''; updateAdminImagePreview(); $('#cancelEdit').classList.add('hidden'); });
async function deleteProduct(id) {
  const product = state.adminProducts.find(item => String(item.id) === String(id)); if (!product || !confirm(`Remove “${product.name}” from the marketplace?`)) return;
  try { await api(`/api/admin/products/${encodeURIComponent(id)}`, { method: 'DELETE' }); await loadAdminProducts(); await loadProducts(); toast('Product removed from the marketplace.'); }
  catch (error) { toast(error.message, true); }
}

document.addEventListener('keydown', event => { if (event.key === 'Escape') { closeLayers(); $('#categorySidebar').classList.remove('open'); } });
async function init() {
  renderCart();setInterval(updateDealCountdowns,1000);setInterval(renderDeals,15000);
  try{const countries=await api('/api/countries');$('#checkoutForm').elements.country.insertAdjacentHTML('beforeend',countries.map(country=>`<option value="${escapeHtml(country)}">${escapeHtml(country)}</option>`).join(''));}catch{}
  try {
    state.csrfToken = (await fetch('/api/csrf').then(r=>r.json())).token;
    state.user = await api('/api/auth/me');
    if(state.user.role==='admin'){state.cart=[];localStorage.setItem('marketly-cart','[]');renderCart();}
    else {const saved=await api('/api/cart');if(saved.length){state.cart=saved;saveCart();}await loadWishlist();}
  } catch { state.user = null; }
  syncAccount(); await loadProducts(); 
}
init();
