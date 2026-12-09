// BACKUP of the old Indian seed data (Spice Route, Biryani House, etc.).
// The live seed (backend/seed.js) was replaced on 2026-12-09 with the exact
// 6 Vercel reference restaurants per the user's explicit instruction.
// This file preserves the old seed so it can be restored: copy the
// seedRestaurants / tablePlans / menuPlans / seedReviews arrays below back
// into backend/seed.js (replacing the new arrays) and re-run `npm run seed`.
// NOTE: /tmp/quickdine3.tar.gz (the old backup tarball) was NOT present in
// this VM when checked on 2026-12-09 — this file is the recovery copy.
const seedRestaurants = [
  {
    name: 'Spice Route',
    description: 'Royal North Indian curries, tandoor classics and rich gravies in a warm, elegant dining room.',
    cuisine: 'North Indian',
    location: 'Connaught Place, New Delhi',
    address: '12 Janpath, Connaught Place, New Delhi 110001',
    priceRange: '$$',
    image: 'https://images.unsplash.com/photo-1585937421612-70a008356fbe',
    rating: 4.6,
  },
  {
    name: 'Biryani House',
    description: 'Slow-cooked Hyderabadi dum biryani, kebabs and raita — a feast for biryani lovers.',
    cuisine: 'Hyderabadi',
    location: 'Banjara Hills, Hyderabad',
    address: 'Road No. 12, Banjara Hills, Hyderabad 500034',
    priceRange: '$$',
    image: 'https://images.unsplash.com/photo-1563379091339-03b21ab4a4f8',
    rating: 4.5,
  },
  {
    name: 'Coastal Flavours',
    description: 'Fresh seafood, coconut curries and appams from the Malabar coast.',
    cuisine: 'South Indian',
    location: 'Indiranagar, Bengaluru',
    address: '100 Feet Road, Indiranagar, Bengaluru 560038',
    priceRange: '$$$',
    image: 'https://images.unsplash.com/photo-1630383249896-424e482df921',
    rating: 4.7,
  },
  {
    name: 'Chaat Chowk',
    description: 'Street-food favourites — pani puri, bhel, aloo tikki and kulfi — in a fun, casual setting.',
    cuisine: 'Street Food',
    location: 'Andheri West, Mumbai',
    address: 'Linking Road, Andheri West, Mumbai 400053',
    priceRange: '$',
    image: 'https://images.unsplash.com/photo-1601050690597-df0568f70950',
    rating: 4.3,
  },
  {
    name: 'Tandoor Nights',
    description: 'Mughlai kebabs, butter chicken and naan, with live tandoor grills and a rooftop view.',
    cuisine: 'Mughlai',
    location: 'Sector 29, Gurugram',
    address: 'Leisure Valley Road, Sector 29, Gurugram 122001',
    priceRange: '$$$',
    image: 'https://images.unsplash.com/photo-1546833999-b9f581a1996d',
    rating: 4.4,
  },
  {
    name: 'The Veg Table',
    description: 'Farm-fresh vegetarian and Jain-friendly thalis, salads and seasonal specials.',
    cuisine: 'Vegetarian',
    location: 'FC Road, Pune',
    address: 'Fergusson College Road, Pune 411005',
    priceRange: '$$',
    image: 'https://images.unsplash.com/photo-1512621776951-a57141f2eefd',
    rating: 4.2,
  },
];

const tablePlans = [
  [
    { tableNumber: 1, capacity: 2, type: 'Indoor' },
    { tableNumber: 2, capacity: 4, type: 'Indoor' },
    { tableNumber: 3, capacity: 4, type: 'Outdoor' },
    { tableNumber: 4, capacity: 6, type: 'VIP' },
  ],
  [
    { tableNumber: 1, capacity: 2, type: 'Indoor' },
    { tableNumber: 2, capacity: 4, type: 'Indoor' },
    { tableNumber: 3, capacity: 6, type: 'Indoor' },
  ],
  [
    { tableNumber: 1, capacity: 2, type: 'Indoor' },
    { tableNumber: 2, capacity: 2, type: 'Outdoor' },
    { tableNumber: 3, capacity: 4, type: 'Indoor' },
    { tableNumber: 4, capacity: 8, type: 'VIP' },
    { tableNumber: 5, capacity: 4, type: 'Outdoor' },
  ],
  [
    { tableNumber: 1, capacity: 2, type: 'Indoor' },
    { tableNumber: 2, capacity: 4, type: 'Indoor' },
    { tableNumber: 3, capacity: 6, type: 'Outdoor' },
  ],
  [
    { tableNumber: 1, capacity: 2, type: 'Indoor' },
    { tableNumber: 2, capacity: 4, type: 'VIP' },
    { tableNumber: 3, capacity: 4, type: 'Outdoor' },
    { tableNumber: 4, capacity: 6, type: 'Indoor' },
  ],
  [
    { tableNumber: 1, capacity: 2, type: 'Indoor' },
    { tableNumber: 2, capacity: 4, type: 'Indoor' },
    { tableNumber: 3, capacity: 6, type: 'Outdoor' },
    { tableNumber: 4, capacity: 4, type: 'VIP' },
  ],
];

const menuPlans = [
  [
    { name: 'Butter Chicken', description: 'Char-grilled chicken in a rich tomato-butter gravy.', price: 420, category: 'Main Course', isVeg: false },
    { name: 'Dal Makhani', description: 'Slow-cooked black lentils with butter and cream.', price: 280, category: 'Main Course', isVeg: true },
    { name: 'Garlic Naan', description: 'Tandoor-baked naan brushed with garlic butter.', price: 90, category: 'Breads', isVeg: true },
  ],
  [
    { name: 'Hyderabadi Chicken Biryani', description: 'Dum-cooked basmati, saffron, fried onions, mirchi ka salan.', price: 380, category: 'Main Course', isVeg: false },
    { name: 'Veg Biryani', description: 'Layered basmati with seasonal vegetables and saffron.', price: 280, category: 'Main Course', isVeg: true },
    { name: 'Chicken 65', description: 'Spicy curry-leaf tossed fried chicken bites.', price: 260, category: 'Starters', isVeg: false },
  ],
  [
    { name: 'Prawn Ghee Roast', description: 'Mangalorean-style prawns roasted in ghee and spices.', price: 520, category: 'Main Course', isVeg: false },
    { name: 'Appam with Veg Stew', description: 'Lace-edged appam with coconut-milk vegetable stew.', price: 240, category: 'Main Course', isVeg: true },
    { name: 'Filter Coffee', description: 'Strong South Indian filter coffee, frothy and hot.', price: 80, category: 'Beverages', isVeg: true },
  ],
  [
    { name: 'Pani Puri (6 pc)', description: 'Crisp puris, spiced potato, mint water and tamarind.', price: 120, category: 'Starters', isVeg: true },
    { name: 'Bhel Puri', description: 'Puffed rice, sev, chutneys, onion and tomato.', price: 110, category: 'Starters', isVeg: true },
    { name: 'Kulfi Falooda', description: 'Malai kulfi with falooda noodles and rose syrup.', price: 150, category: 'Desserts', isVeg: true },
  ],
  [
    { name: 'Murgh Malai Kebab', description: 'Creamy char-grilled chicken kebabs.', price: 460, category: 'Starters', isVeg: false },
    { name: 'Butter Chicken', description: 'Tandoori chicken folded into tomato-butter gravy.', price: 440, category: 'Main Course', isVeg: false },
    { name: 'Phirni', description: 'Chilled saffron rice pudding in an earthen bowl.', price: 140, category: 'Desserts', isVeg: true },
  ],
  [
    { name: 'Paneer Tikka Masala', description: 'Smoky paneer tikka in a spiced tomato gravy.', price: 340, category: 'Main Course', isVeg: true },
    { name: 'Veg Kolhapuri', description: 'Fiery mixed-vegetable curry, Kolhapuri style.', price: 300, category: 'Main Course', isVeg: true },
    { name: 'Masala Chaas', description: 'Spiced buttermilk with roasted cumin.', price: 60, category: 'Beverages', isVeg: true },
  ],
];

const seedReviews = [
  { restaurant: 'Spice Route', rating: 5, comment: 'Best butter chicken in CP. Warm service, great ambience.' },
  { restaurant: 'Spice Route', rating: 4, comment: 'Lovely food, a little slow on weekends.' },
  { restaurant: 'Biryani House', rating: 5, comment: 'Authentic dum biryani — the real deal.' },
  { restaurant: 'Coastal Flavours', rating: 4, comment: 'Fresh seafood and a beautiful appam. Worth the price.' },
];

module.exports = { seedRestaurants, tablePlans, menuPlans, seedReviews };
