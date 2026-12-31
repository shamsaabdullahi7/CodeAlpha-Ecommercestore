const db = require('./models');

const products = [
  ['Ceramide Cloud Cream','Skincare',42,58,'https://images.unsplash.com/photo-1556229010-6c3f2c9ca5f8','Bestseller'],
  ['Dewdrop Vitamin C Serum','Skincare',54,72,'https://images.unsplash.com/photo-1608248543803-ba4f8c70ae0b','New Arrival'],
  ['Velvet Cleansing Balm','Skincare',36,48,'https://images.unsplash.com/photo-1571781926291-c477ebfd024b','Popular'],
  ['Midnight Renewal Oil','Skincare',68,88,'https://images.unsplash.com/photo-1601049541289-9b1b7bbbfe19',''],
  ['Daily Mineral SPF 50','Skincare',32,42,'https://images.unsplash.com/photo-1556228720-195a672e8a03',''],
  ['Soft Focus Skin Tint','Makeup',38,48,'https://images.unsplash.com/photo-1522335789203-aabd1fc54bc9','Bestseller'],
  ['Satin Lip Colour — Rosewood','Makeup',28,36,'https://images.unsplash.com/photo-1586495777744-4413f21062fa','Popular'],
  ['Luminous Cream Blush','Makeup',30,39,'https://images.unsplash.com/photo-1596462502278-27bfdc403348','New Arrival'],
  ['Velvet Kajal Pencil','Makeup',22,29,'https://images.unsplash.com/photo-1512496015851-a90fb38ba796',''],
  ['Éclat Lengthening Mascara','Makeup',26,34,'https://images.unsplash.com/photo-1631214540242-7e34c6ec39cc',''],
  ['Rose Veil Eau de Parfum','Fragrance',112,145,'https://images.unsplash.com/photo-1594035910387-fea47794261f','Bestseller'],
  ['Santal No. 8 Eau de Parfum','Fragrance',138,175,'https://images.unsplash.com/photo-1592945403244-b3fbafd7f539','New Arrival'],
  ['Petal & Musk Travel Set','Fragrance',48,62,'https://images.unsplash.com/photo-1541643600914-78b084683601','Popular'],
  ['Golden Hour Hair Oil','Haircare',34,45,'https://images.unsplash.com/photo-1527799820374-dcf8d9d4a388','Bestseller'],
  ['Nourish & Repair Hair Mask','Haircare',39,52,'https://images.unsplash.com/photo-1608248543803-ba4f8c70ae0b',''],
  ['Silk Finish Leave-In Mist','Haircare',31,40,'https://images.unsplash.com/photo-1608571423902-eed4a5ad8108','New Arrival'],
  ['Sculpted Rose Quartz Gua Sha','Beauty Accessories',29,38,'https://images.unsplash.com/photo-1611930022073-b7a4ba5fcccd','Popular'],
  ['AURELLE Ritual Brush Set','Beauty Accessories',44,58,'https://images.unsplash.com/photo-1631214540242-7e34c6ec39cc',''],
  ['Cloud Nine Spa Headband','Beauty Accessories',18,24,'https://images.unsplash.com/photo-1608248543803-ba4f8c70ae0b','New Arrival'],
  ['Silk Sleep Beauty Wrap','Beauty Accessories',52,68,'https://images.unsplash.com/photo-1527799820374-dcf8d9d4a388',''],
  ['Barrier Comfort Toner','Skincare',34,45,'https://images.unsplash.com/photo-1608248543803-ba4f8c70ae0b',''],
  ['Peptide Eye Concentrate','Skincare',46,60,'https://images.unsplash.com/photo-1571781926291-c477ebfd024b','New Arrival'],
  ['Sheer Glow Liquid Highlighter','Makeup',33,43,'https://images.unsplash.com/photo-1522335789203-aabd1fc54bc9',''],
  ['Everyday Brow Definer','Makeup',21,28,'https://images.unsplash.com/photo-1512496015851-a90fb38ba796','Bestseller'],
  ['Cedar Bloom Discovery Set','Fragrance',39,52,'https://images.unsplash.com/photo-1541643600914-78b084683601','New Arrival'],
  ['Amber Petal Body Mist','Fragrance',32,42,'https://images.unsplash.com/photo-1594035910387-fea47794261f',''],
  ['Glossing Hair Serum','Haircare',29,38,'https://images.unsplash.com/photo-1527799820374-dcf8d9d4a388',''],
  ['Scalp Massage Brush','Haircare',24,32,'https://images.unsplash.com/photo-1608571423902-eed4a5ad8108','Popular'],
  ['Satin Makeup Pouch','Beauty Accessories',36,48,'https://images.unsplash.com/photo-1631214540242-7e34c6ec39cc',''],
  ['Reusable Cleansing Pads','Beauty Accessories',19,25,'https://images.unsplash.com/photo-1611930022073-b7a4ba5fcccd','']
];
const copy = {
  Skincare: 'A considered daily essential, formulated to support a balanced, comfortable-looking complexion. Thoughtful textures make your skincare ritual feel like a moment of calm.',
  Makeup: 'Designed for effortless self-expression, this beauty essential blends refined color with a comfortable feel. Wear it your way, from a soft everyday look to something more defined.',
  Fragrance: 'A modern, memorable scent with a beautifully considered balance. Made to become part of your personal ritual, from the first impression to the lingering final note.',
  Haircare: 'A nourishing care essential created to leave hair feeling soft, healthy-looking and beautifully manageable. Bring a little salon-inspired care into your everyday routine.',
  'Beauty Accessories': 'A thoughtfully selected tool for a more beautiful everyday ritual. Refined in feel and function, it makes your beauty routine a little more considered.'
};
const insert = db.prepare(`INSERT INTO products(name,category,price,compareAtPrice,description,image,badge,featured,rating,reviewCount,stock)
 VALUES(?,?,?,?,?,?,?,?,?,?,?)`);
const seed = db.transaction(() => {
  products.forEach(([name,category,price,was,photo,badge], index) => {
    if (db.prepare('SELECT 1 FROM products WHERE name=?').get(name)) return;
    insert.run(name, category, price, was, copy[category], `${photo}?auto=format&fit=crop&w=900&q=85`, badge, Number(index < 8), 4.4 + (index % 6) / 10, 36 + index * 17, 35 + (index * 13) % 100);
  });
  db.prepare("UPDATE products SET category='Skincare' WHERE category IN ('Beauty','Beauty & Skincare')").run();
  db.prepare("UPDATE products SET category='Beauty Accessories' WHERE category='Luxury Accessories'").run();
});
seed();
console.log(`AURELLE beauty catalog ready (${db.prepare('SELECT COUNT(*) AS n FROM products WHERE category IN (\'Skincare\',\'Makeup\',\'Fragrance\',\'Haircare\',\'Beauty Accessories\')').get().n} beauty products).`);
db.close();
