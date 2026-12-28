import {
  AuditLogEntry,
  CustomerRecord,
  DiningTable,
  FeedbackEntry,
  HistoricalDaySale,
  KitchenStation,
  MenuCategory,
  MenuItem,
  Order,
  OrderSource,
  OrderStatus,
  Payment,
  PaymentMethod,
  PaymentStatus,
  Restaurant,
  StaffMember,
  TableStatus,
  UserRole,
} from '../src/types/restaurant.ts';
import { generateQrToken, hashPassword } from './security.ts';

export interface StaffAccount extends StaffMember {
  passwordHash: string;
}

export interface SeedDatabase {
  restaurants: Restaurant[];
  staff: StaffAccount[];
  categories: MenuCategory[];
  menuItems: MenuItem[];
  tables: DiningTable[];
  orders: Order[];
  payments: Payment[];
  customers: CustomerRecord[];
  feedback: FeedbackEntry[];
  auditLogs: AuditLogEntry[];
  historicalSales: Record<string, HistoricalDaySale[]>;
}

const IMG = {
  paneerTikka: '/src/assets/images/dish_paneer_tikka_1798498503431.jpg',
  butterChicken: '/src/assets/images/dish_butter_chicken_1798498503811.jpg',
  biryani: '/src/assets/images/dish_biryani_pot_1798498503468.jpg',
  noodles: '/src/assets/images/dish_hakka_noodles_1798498504435.jpg',
  pizza: '/src/assets/images/dish_margherita_pizza_1798498505238.jpg',
};

function minutesAgoIso(mins: number): string {
  return new Date(Date.now() - mins * 60_000).toISOString();
}

export function buildSeedDatabase(): SeedDatabase {
  const demoEnabled = process.env.DEMO_MODE !== 'false';
  const defaultDemoPass = process.env.DEMO_DEFAULT_PASSWORD || 'Demo@12345';
  const nowIso = new Date().toISOString();

  const spiceGardenId = 'rest_spice_garden';
  const bombayBistroId = 'rest_bombay_bistro';

  const restaurants: Restaurant[] = [
    {
      id: spiceGardenId,
      slug: 'spice-garden',
      name: 'Spice Garden',
      tagline: 'Contemporary North Indian kitchen & clay-oven dining',
      location: 'Connaught Place, New Delhi',
      currency: 'INR',
      currencySymbol: '₹',
      taxRate: 5,
      status: 'ACTIVE',
      plan: 'ENTERPRISE',
      phone: '+91 11 4100 8820',
      email: 'hello@spicegarden.demo',
      address: 'Block B-14, Inner Circle, Connaught Place, New Delhi 110001',
      openHours: '11:30 AM – 11:30 PM',
      allowGuestOrdering: true,
      demoMode: demoEnabled,
      createdAt: minutesAgoIso(60 * 24 * 90),
    },
    {
      id: bombayBistroId,
      slug: 'bombay-bistro',
      name: 'Bombay Bistro',
      tagline: 'Coastal plates, Irani chai & modern Mumbai grill',
      location: 'Bandra West, Mumbai',
      currency: 'INR',
      currencySymbol: '₹',
      taxRate: 5,
      status: 'ACTIVE',
      plan: 'GROWTH',
      phone: '+91 22 2600 4412',
      email: 'desk@bombaybistro.demo',
      address: '16th Road, Pali Hill, Bandra West, Mumbai 400050',
      openHours: '12:00 PM – 12:00 AM',
      allowGuestOrdering: true,
      demoMode: demoEnabled,
      createdAt: minutesAgoIso(60 * 24 * 45),
    },
  ];

  const demoPasswordHash = hashPassword(defaultDemoPass);

  const staff: StaffAccount[] = demoEnabled
    ? [
        {
          id: 'staff_super_admin',
          restaurantId: spiceGardenId,
          name: 'Aarav Mehta',
          email: 'superadmin@demo.com',
          role: UserRole.SUPER_ADMIN,
          active: true,
          assignedTableNumbers: [],
          passwordHash: demoPasswordHash,
          createdAt: minutesAgoIso(60 * 24 * 90),
        },
        {
          id: 'staff_admin_sg',
          restaurantId: spiceGardenId,
          name: 'Priya Sharma',
          email: 'admin@demo.com',
          role: UserRole.RESTAURANT_ADMIN,
          active: true,
          assignedTableNumbers: [],
          passwordHash: demoPasswordHash,
          createdAt: minutesAgoIso(60 * 24 * 80),
        },
        {
          id: 'staff_waiter_sg',
          restaurantId: spiceGardenId,
          name: 'Rohan Verma',
          email: 'waiter@demo.com',
          role: UserRole.WAITER,
          active: true,
          assignedTableNumbers: [1, 2, 3, 4, 5, 6],
          passwordHash: demoPasswordHash,
          createdAt: minutesAgoIso(60 * 24 * 60),
        },
        {
          id: 'staff_chef_sg',
          restaurantId: spiceGardenId,
          name: 'Chef Vikram Nair',
          email: 'chef@demo.com',
          role: UserRole.CHEF,
          active: true,
          assignedTableNumbers: [],
          passwordHash: demoPasswordHash,
          createdAt: minutesAgoIso(60 * 24 * 60),
        },
        {
          id: 'staff_waiter_sg2',
          restaurantId: spiceGardenId,
          name: 'Ananya Rao',
          email: 'ananya@spicegarden.demo',
          role: UserRole.WAITER,
          active: true,
          assignedTableNumbers: [7, 8, 9, 10],
          passwordHash: demoPasswordHash,
          createdAt: minutesAgoIso(60 * 24 * 35),
        },
      ]
    : [];

  const categories: MenuCategory[] = [
    { id: 'cat_starters', restaurantId: spiceGardenId, name: 'Starters', sortOrder: 1, active: true },
    { id: 'cat_main', restaurantId: spiceGardenId, name: 'Main Course', sortOrder: 2, active: true },
    { id: 'cat_biryani', restaurantId: spiceGardenId, name: 'Biryani', sortOrder: 3, active: true },
    { id: 'cat_chinese', restaurantId: spiceGardenId, name: 'Chinese', sortOrder: 4, active: true },
    { id: 'cat_pizza', restaurantId: spiceGardenId, name: 'Pizza & Burgers', sortOrder: 5, active: true },
    { id: 'cat_beverages', restaurantId: spiceGardenId, name: 'Beverages', sortOrder: 6, active: true },
    { id: 'cat_desserts', restaurantId: spiceGardenId, name: 'Desserts', sortOrder: 7, active: true },
    // Secondary tenant categories
    { id: 'cat_bb_plates', restaurantId: bombayBistroId, name: 'Coastal Plates', sortOrder: 1, active: true },
    { id: 'cat_bb_drinks', restaurantId: bombayBistroId, name: 'Irani Cafe', sortOrder: 2, active: true },
  ];

  const menuItems: MenuItem[] = [
    // Starters
    { id: 'item_paneer_tikka', restaurantId: spiceGardenId, categoryId: 'cat_starters', name: 'Paneer Tikka', description: 'Charcoal-grilled cottage cheese marinated in hung curd, Kashmiri chilli, and ajwain with mint chutney.', price: 220, isVeg: true, isBestseller: true, available: true, prepMinutes: 14, station: KitchenStation.TANDOOR, imageUrl: IMG.paneerTikka },
    { id: 'item_veg_spring_roll', restaurantId: spiceGardenId, categoryId: 'cat_starters', name: 'Veg Spring Roll', description: 'Crisp hand-rolled pastry filled with wok-tossed julienned vegetables and sweet garlic dip.', price: 140, isVeg: true, isBestseller: false, available: true, prepMinutes: 10, station: KitchenStation.CHINESE, imageUrl: IMG.noodles },
    { id: 'item_chicken_tikka', restaurantId: spiceGardenId, categoryId: 'cat_starters', name: 'Chicken Tikka', description: 'Smoky boneless chicken morsels roasted in our brass tandoor with toasted cumin and lime.', price: 260, isVeg: false, isBestseller: true, available: true, prepMinutes: 16, station: KitchenStation.TANDOOR, imageUrl: IMG.paneerTikka },
    { id: 'item_crispy_corn', restaurantId: spiceGardenId, categoryId: 'cat_starters', name: 'Crispy Corn', description: 'Golden sweet corn kernels tossed with cracked pepper, scallion, and tangy chaat spice.', price: 160, isVeg: true, isBestseller: false, available: true, prepMinutes: 10, station: KitchenStation.CHINESE, imageUrl: IMG.paneerTikka },

    // Main Course
    { id: 'item_paneer_butter_masala', restaurantId: spiceGardenId, categoryId: 'cat_main', name: 'Paneer Butter Masala', description: 'Velvety tomato-cashew gravy finished with cultured butter, kasuri methi, and soft paneer cubes.', price: 240, isVeg: true, isBestseller: true, available: true, prepMinutes: 16, station: KitchenStation.MAIN, imageUrl: IMG.butterChicken },
    { id: 'item_dal_makhani', restaurantId: spiceGardenId, categoryId: 'cat_main', name: 'Dal Makhani', description: 'Whole black lentils slow-simmered for 18 hours over live embers with cream and white butter.', price: 190, isVeg: true, isBestseller: true, available: true, prepMinutes: 12, station: KitchenStation.MAIN, imageUrl: IMG.butterChicken },
    { id: 'item_kadai_paneer', restaurantId: spiceGardenId, categoryId: 'cat_main', name: 'Kadai Paneer', description: 'Fresh paneer tossed in an iron wok with roasted coriander seeds, bell peppers, and ginger.', price: 230, isVeg: true, isBestseller: false, available: true, prepMinutes: 15, station: KitchenStation.MAIN, imageUrl: IMG.butterChicken },
    { id: 'item_butter_chicken', restaurantId: spiceGardenId, categoryId: 'cat_main', name: 'Butter Chicken', description: 'Tandoor-charred chicken simmered in rich smoked tomato makhani sauce and fresh cream.', price: 290, isVeg: false, isBestseller: true, available: true, prepMinutes: 18, station: KitchenStation.MAIN, imageUrl: IMG.butterChicken },
    { id: 'item_shahi_paneer', restaurantId: spiceGardenId, categoryId: 'cat_main', name: 'Shahi Paneer', description: 'Royal cardamom-saffron almond reduction enveloping delicately spiced paneer.', price: 250, isVeg: true, isBestseller: false, available: true, prepMinutes: 16, station: KitchenStation.MAIN, imageUrl: IMG.butterChicken },

    // Biryani
    { id: 'item_veg_biryani', restaurantId: spiceGardenId, categoryId: 'cat_biryani', name: 'Veg Biryani', description: 'Aged basmati layered with seasonal vegetables, rose water, fried onions, and house raita.', price: 180, isVeg: true, isBestseller: false, available: true, prepMinutes: 18, station: KitchenStation.MAIN, imageUrl: IMG.biryani },
    { id: 'item_chicken_biryani', restaurantId: spiceGardenId, categoryId: 'cat_biryani', name: 'Chicken Biryani', description: 'Dum-sealed saffron clay pot biryani with spiced chicken, caramelized shallots, and mint.', price: 240, isVeg: false, isBestseller: true, available: true, prepMinutes: 20, station: KitchenStation.MAIN, imageUrl: IMG.biryani },
    { id: 'item_mutton_biryani', restaurantId: spiceGardenId, categoryId: 'cat_biryani', name: 'Mutton Biryani', description: 'Slow-braised goat cuts steamed under flaky pastry with whole garam masala and saffron rice.', price: 320, isVeg: false, isBestseller: true, available: true, prepMinutes: 25, station: KitchenStation.MAIN, imageUrl: IMG.biryani },

    // Chinese
    { id: 'item_veg_hakka_noodles', restaurantId: spiceGardenId, categoryId: 'cat_chinese', name: 'Veg Hakka Noodles', description: 'High-flame wok noodles tossed with crisp peppers, cabbage, light soy, and white pepper.', price: 160, isVeg: true, isBestseller: true, available: true, prepMinutes: 12, station: KitchenStation.CHINESE, imageUrl: IMG.noodles },
    { id: 'item_chicken_noodles', restaurantId: spiceGardenId, categoryId: 'cat_chinese', name: 'Chicken Noodles', description: 'Smoky street-style noodles stir-fried with shredded chicken, garlic, and spring onion greens.', price: 210, isVeg: false, isBestseller: false, available: true, prepMinutes: 14, station: KitchenStation.CHINESE, imageUrl: IMG.noodles },
    { id: 'item_veg_fried_rice', restaurantId: spiceGardenId, categoryId: 'cat_chinese', name: 'Veg Fried Rice', description: 'Fragrant jasmine rice flash-tossed with diced carrots, beans, sesame oil, and burnt garlic.', price: 150, isVeg: true, isBestseller: false, available: true, prepMinutes: 10, station: KitchenStation.CHINESE, imageUrl: IMG.noodles },
    { id: 'item_chilli_paneer', restaurantId: spiceGardenId, categoryId: 'cat_chinese', name: 'Chilli Paneer', description: 'Crisp cottage cheese tossed in dark soy, fiery green chillies, garlic, and bell peppers.', price: 210, isVeg: true, isBestseller: true, available: true, prepMinutes: 13, station: KitchenStation.CHINESE, imageUrl: IMG.noodles },

    // Pizza & Burgers
    { id: 'item_margherita_pizza', restaurantId: spiceGardenId, categoryId: 'cat_pizza', name: 'Margherita Pizza', description: 'Blistered wood-fired sourdough crust, San Marzano tomato, fresh mozzarella, and sweet basil.', price: 199, isVeg: true, isBestseller: true, available: true, prepMinutes: 15, station: KitchenStation.PIZZA, imageUrl: IMG.pizza },
    { id: 'item_farmhouse_pizza', restaurantId: spiceGardenId, categoryId: 'cat_pizza', name: 'Farmhouse Pizza', description: 'Loaded with fire-roasted peppers, olives, wild mushrooms, onions, and aged mozzarella.', price: 279, isVeg: true, isBestseller: false, available: true, prepMinutes: 16, station: KitchenStation.PIZZA, imageUrl: IMG.pizza },
    { id: 'item_veg_burger', restaurantId: spiceGardenId, categoryId: 'cat_pizza', name: 'Veg Burger', description: 'Crisp herb-potato patty, house chipotle aioli, pickled gherkins, and toasted brioche bun.', price: 99, isVeg: true, isBestseller: false, available: true, prepMinutes: 10, station: KitchenStation.PIZZA, imageUrl: IMG.pizza },
    { id: 'item_chicken_burger', restaurantId: spiceGardenId, categoryId: 'cat_pizza', name: 'Chicken Burger', description: 'Buttermilk-crisp chicken fillet with melted cheddar, crisp slaw, and smoked garlic mayo.', price: 149, isVeg: false, isBestseller: true, available: true, prepMinutes: 12, station: KitchenStation.PIZZA, imageUrl: IMG.pizza },

    // Beverages (clean bespoke vector cards rendered when imageUrl omitted)
    { id: 'item_cold_coffee', restaurantId: spiceGardenId, categoryId: 'cat_beverages', name: 'Cold Coffee', description: 'Slow-brewed espresso whipped over chilled milk, raw sugar, and dark cocoa dusting.', price: 120, isVeg: true, isBestseller: true, available: true, prepMinutes: 5, station: KitchenStation.BEVERAGE },
    { id: 'item_fresh_lime_soda', restaurantId: spiceGardenId, categoryId: 'cat_beverages', name: 'Fresh Lime Soda', description: 'Pressed kagzi lime with sparkling club soda, black salt, and sweet or salted finish.', price: 70, isVeg: true, isBestseller: false, available: true, prepMinutes: 3, station: KitchenStation.BEVERAGE },
    { id: 'item_masala_chai', restaurantId: spiceGardenId, categoryId: 'cat_beverages', name: 'Masala Chai', description: 'Assam CTC tea steeped with crushed green cardamom, fresh ginger, and warm milk.', price: 30, isVeg: true, isBestseller: true, available: true, prepMinutes: 5, station: KitchenStation.BEVERAGE },
    { id: 'item_mineral_water', restaurantId: spiceGardenId, categoryId: 'cat_beverages', name: 'Mineral Water', description: 'Chilled 1L bottled Himalayan spring drinking water.', price: 30, isVeg: true, isBestseller: false, available: true, prepMinutes: 1, station: KitchenStation.BEVERAGE },

    // Desserts
    { id: 'item_gulab_jamun', restaurantId: spiceGardenId, categoryId: 'cat_desserts', name: 'Gulab Jamun', description: 'Warm golden milk-solid dumplings soaked in cardamom-rose saffron syrup.', price: 60, isVeg: true, isBestseller: true, available: true, prepMinutes: 5, station: KitchenStation.DESSERT },
    { id: 'item_chocolate_brownie', restaurantId: spiceGardenId, categoryId: 'cat_desserts', name: 'Chocolate Brownie', description: 'Fudgy 70% dark chocolate walnut brownie served warm with molten ganache.', price: 110, isVeg: true, isBestseller: false, available: true, prepMinutes: 6, station: KitchenStation.DESSERT },
    { id: 'item_vanilla_ice_cream', restaurantId: spiceGardenId, categoryId: 'cat_desserts', name: 'Vanilla Ice Cream', description: 'Small-batch Madagascar vanilla bean gelato finished with toasted almond slivers.', price: 80, isVeg: true, isBestseller: false, available: true, prepMinutes: 3, station: KitchenStation.DESSERT },

    // Bombay Bistro sample items
    { id: 'item_bb_ghee_roast', restaurantId: bombayBistroId, categoryId: 'cat_bb_plates', name: 'Paneer Ghee Roast', description: 'Kundapur-spiced cottage cheese roasted in clarified butter with flaky Malabar parotta.', price: 295, isVeg: true, isBestseller: true, available: true, prepMinutes: 15, station: KitchenStation.MAIN, imageUrl: IMG.butterChicken },
    { id: 'item_bb_bun_maska', restaurantId: bombayBistroId, categoryId: 'cat_bb_drinks', name: 'Bun Maska & Chai', description: 'Warm sweet milk bun slathered with whipped white butter alongside Irani cutting chai.', price: 110, isVeg: true, isBestseller: true, available: true, prepMinutes: 6, station: KitchenStation.BEVERAGE },
  ];

  // Fixed predictable demo QR tokens for first 3 tables (cryptographic random format) so demo URLs are easy to share
  const initialTokens = [
    'sg_t1_9kF2mQ7pX4vR',
    'sg_t2_3wN8cL5zH1yT',
    'sg_t3_6bV4jD2sP9qM',
    generateQrToken(),
    generateQrToken(),
    generateQrToken(),
    generateQrToken(),
    generateQrToken(),
    generateQrToken(),
    generateQrToken(),
  ];

  const tables: DiningTable[] = Array.from({ length: 10 }, (_, idx) => {
    const num = idx + 1;
    const isOccupied = [1, 3, 5, 7].includes(num);
    const isBillReq = num === 5;
    return {
      id: `tbl_sg_${num}`,
      restaurantId: spiceGardenId,
      number: num,
      label: num <= 4 ? `Window ${num}` : num <= 8 ? `Main Hall ${num}` : `Booth ${num}`,
      capacity: num % 2 === 0 ? 4 : num === 9 ? 6 : 2,
      qrToken: initialTokens[idx],
      status: isBillReq
        ? TableStatus.BILL_REQUESTED
        : isOccupied
          ? TableStatus.OCCUPIED
          : TableStatus.AVAILABLE,
      assignedWaiterId: num <= 6 ? 'staff_waiter_sg' : 'staff_waiter_sg2',
      sessionId: isOccupied ? `sess_sg_${num}` : undefined,
      sessionStartedAt: isOccupied ? minutesAgoIso(25 + num * 4) : undefined,
    };
  });

  tables.push(
    { id: 'tbl_bb_1', restaurantId: bombayBistroId, number: 1, label: 'Terrace 1', capacity: 4, qrToken: generateQrToken(), status: TableStatus.AVAILABLE },
    { id: 'tbl_bb_2', restaurantId: bombayBistroId, number: 2, label: 'Corner 2', capacity: 2, qrToken: generateQrToken(), status: TableStatus.AVAILABLE }
  );

  const orders: Order[] = [
    {
      id: 'ord_1041',
      restaurantId: spiceGardenId,
      orderNumber: 'SG-1041',
      tableId: 'tbl_sg_1',
      tableNumber: 1,
      tableLabel: 'Window 1',
      source: OrderSource.QR,
      createdBy: 'Guest (QR Table 1)',
      items: [
        { menuItemId: 'item_paneer_tikka', name: 'Paneer Tikka', unitPrice: 220, quantity: 1, isVeg: true, station: KitchenStation.TANDOOR, specialInstructions: 'Extra mint chutney' },
        { menuItemId: 'item_cold_coffee', name: 'Cold Coffee', unitPrice: 120, quantity: 2, isVeg: true, station: KitchenStation.BEVERAGE },
      ],
      subtotal: 460,
      tax: 23,
      discount: 0,
      total: 483,
      status: OrderStatus.PENDING,
      paymentStatus: PaymentStatus.UNPAID,
      specialInstructions: 'Less spicy for the tikka please.',
      history: [{ status: OrderStatus.PENDING, changedBy: 'Guest (QR Table 1)', at: minutesAgoIso(4) }],
      createdAt: minutesAgoIso(4),
      updatedAt: minutesAgoIso(4),
    },
    {
      id: 'ord_1040',
      restaurantId: spiceGardenId,
      orderNumber: 'SG-1040',
      tableId: 'tbl_sg_3',
      tableNumber: 3,
      tableLabel: 'Window 3',
      source: OrderSource.WAITER,
      createdBy: 'Rohan Verma',
      items: [
        { menuItemId: 'item_butter_chicken', name: 'Butter Chicken', unitPrice: 290, quantity: 1, isVeg: false, station: KitchenStation.MAIN },
        { menuItemId: 'item_dal_makhani', name: 'Dal Makhani', unitPrice: 190, quantity: 1, isVeg: true, station: KitchenStation.MAIN },
        { menuItemId: 'item_chicken_biryani', name: 'Chicken Biryani', unitPrice: 240, quantity: 1, isVeg: false, station: KitchenStation.MAIN },
      ],
      subtotal: 720,
      tax: 36,
      discount: 0,
      total: 756,
      status: OrderStatus.ACCEPTED,
      paymentStatus: PaymentStatus.UNPAID,
      history: [
        { status: OrderStatus.PENDING, changedBy: 'Rohan Verma', at: minutesAgoIso(11) },
        { status: OrderStatus.ACCEPTED, changedBy: 'Chef Vikram Nair', at: minutesAgoIso(9) },
      ],
      createdAt: minutesAgoIso(11),
      updatedAt: minutesAgoIso(9),
    },
    {
      id: 'ord_1039',
      restaurantId: spiceGardenId,
      orderNumber: 'SG-1039',
      tableId: 'tbl_sg_7',
      tableNumber: 7,
      tableLabel: 'Main Hall 7',
      source: OrderSource.QR,
      createdBy: 'Guest (QR Table 7)',
      items: [
        { menuItemId: 'item_veg_hakka_noodles', name: 'Veg Hakka Noodles', unitPrice: 160, quantity: 2, isVeg: true, station: KitchenStation.CHINESE },
        { menuItemId: 'item_chilli_paneer', name: 'Chilli Paneer', unitPrice: 210, quantity: 1, isVeg: true, station: KitchenStation.CHINESE, specialInstructions: 'Dry style' },
      ],
      subtotal: 530,
      tax: 26.5,
      discount: 0,
      total: 556.5,
      status: OrderStatus.PREPARING,
      paymentStatus: PaymentStatus.UNPAID,
      history: [
        { status: OrderStatus.PENDING, changedBy: 'Guest (QR Table 7)', at: minutesAgoIso(18) },
        { status: OrderStatus.ACCEPTED, changedBy: 'Chef Vikram Nair', at: minutesAgoIso(16) },
        { status: OrderStatus.PREPARING, changedBy: 'Chef Vikram Nair', at: minutesAgoIso(14) },
      ],
      createdAt: minutesAgoIso(18),
      updatedAt: minutesAgoIso(14),
    },
    {
      id: 'ord_1038',
      restaurantId: spiceGardenId,
      orderNumber: 'SG-1038',
      tableId: 'tbl_sg_5',
      tableNumber: 5,
      tableLabel: 'Main Hall 5',
      source: OrderSource.WAITER,
      createdBy: 'Rohan Verma',
      items: [
        { menuItemId: 'item_margherita_pizza', name: 'Margherita Pizza', unitPrice: 199, quantity: 1, isVeg: true, station: KitchenStation.PIZZA },
        { menuItemId: 'item_chicken_burger', name: 'Chicken Burger', unitPrice: 149, quantity: 2, isVeg: false, station: KitchenStation.PIZZA },
        { menuItemId: 'item_fresh_lime_soda', name: 'Fresh Lime Soda', unitPrice: 70, quantity: 2, isVeg: true, station: KitchenStation.BEVERAGE },
      ],
      subtotal: 637,
      tax: 31.85,
      discount: 0,
      total: 668.85,
      status: OrderStatus.READY,
      paymentStatus: PaymentStatus.UNPAID,
      history: [
        { status: OrderStatus.PENDING, changedBy: 'Rohan Verma', at: minutesAgoIso(24) },
        { status: OrderStatus.ACCEPTED, changedBy: 'Chef Vikram Nair', at: minutesAgoIso(22) },
        { status: OrderStatus.PREPARING, changedBy: 'Chef Vikram Nair', at: minutesAgoIso(19) },
        { status: OrderStatus.READY, changedBy: 'Chef Vikram Nair', at: minutesAgoIso(2) },
      ],
      createdAt: minutesAgoIso(24),
      updatedAt: minutesAgoIso(2),
    },
    {
      id: 'ord_1037',
      restaurantId: spiceGardenId,
      orderNumber: 'SG-1037',
      tableId: 'tbl_sg_2',
      tableNumber: 2,
      tableLabel: 'Window 2',
      source: OrderSource.QR,
      createdBy: 'Guest (QR Table 2)',
      items: [
        { menuItemId: 'item_mutton_biryani', name: 'Mutton Biryani', unitPrice: 320, quantity: 2, isVeg: false, station: KitchenStation.MAIN },
        { menuItemId: 'item_gulab_jamun', name: 'Gulab Jamun', unitPrice: 60, quantity: 2, isVeg: true, station: KitchenStation.DESSERT },
      ],
      subtotal: 760,
      tax: 38,
      discount: 0,
      total: 798,
      status: OrderStatus.COMPLETED,
      paymentStatus: PaymentStatus.PAID,
      history: [
        { status: OrderStatus.PENDING, changedBy: 'Guest (QR Table 2)', at: minutesAgoIso(95) },
        { status: OrderStatus.COMPLETED, changedBy: 'Priya Sharma', at: minutesAgoIso(48) },
      ],
      createdAt: minutesAgoIso(95),
      updatedAt: minutesAgoIso(48),
    },
    {
      id: 'ord_1036',
      restaurantId: spiceGardenId,
      orderNumber: 'SG-1036',
      tableId: 'tbl_sg_4',
      tableNumber: 4,
      tableLabel: 'Window 4',
      source: OrderSource.WAITER,
      createdBy: 'Rohan Verma',
      items: [
        { menuItemId: 'item_paneer_butter_masala', name: 'Paneer Butter Masala', unitPrice: 240, quantity: 2, isVeg: true, station: KitchenStation.MAIN },
        { menuItemId: 'item_chocolate_brownie', name: 'Chocolate Brownie', unitPrice: 110, quantity: 2, isVeg: true, station: KitchenStation.DESSERT },
      ],
      subtotal: 700,
      tax: 35,
      discount: 0,
      total: 735,
      status: OrderStatus.COMPLETED,
      paymentStatus: PaymentStatus.PAID,
      history: [
        { status: OrderStatus.PENDING, changedBy: 'Rohan Verma', at: minutesAgoIso(140) },
        { status: OrderStatus.COMPLETED, changedBy: 'Priya Sharma', at: minutesAgoIso(85) },
      ],
      createdAt: minutesAgoIso(140),
      updatedAt: minutesAgoIso(85),
    },
    {
      id: 'ord_1035',
      restaurantId: spiceGardenId,
      orderNumber: 'SG-1035',
      tableId: 'tbl_sg_6',
      tableNumber: 6,
      tableLabel: 'Main Hall 6',
      source: OrderSource.QR,
      createdBy: 'Guest (QR Table 6)',
      items: [
        { menuItemId: 'item_farmhouse_pizza', name: 'Farmhouse Pizza', unitPrice: 279, quantity: 1, isVeg: true, station: KitchenStation.PIZZA },
        { menuItemId: 'item_chicken_tikka', name: 'Chicken Tikka', unitPrice: 260, quantity: 1, isVeg: false, station: KitchenStation.TANDOOR },
        { menuItemId: 'item_masala_chai', name: 'Masala Chai', unitPrice: 30, quantity: 3, isVeg: true, station: KitchenStation.BEVERAGE },
      ],
      subtotal: 629,
      tax: 31.45,
      discount: 0,
      total: 660.45,
      status: OrderStatus.COMPLETED,
      paymentStatus: PaymentStatus.PAID,
      history: [
        { status: OrderStatus.PENDING, changedBy: 'Guest (QR Table 6)', at: minutesAgoIso(210) },
        { status: OrderStatus.COMPLETED, changedBy: 'Priya Sharma', at: minutesAgoIso(160) },
      ],
      createdAt: minutesAgoIso(210),
      updatedAt: minutesAgoIso(160),
    },
  ];

  const payments: Payment[] = [
    { id: 'pay_901', restaurantId: spiceGardenId, orderId: 'ord_1037', orderNumber: 'SG-1037', tableNumber: 2, method: PaymentMethod.UPI, amount: 798, status: 'CAPTURED', idempotencyKey: 'seed_pay_901', reference: 'UPI-SG-88412', createdAt: minutesAgoIso(47) },
    { id: 'pay_902', restaurantId: spiceGardenId, orderId: 'ord_1036', orderNumber: 'SG-1036', tableNumber: 4, method: PaymentMethod.ONLINE, amount: 735, status: 'CAPTURED', idempotencyKey: 'seed_pay_902', reference: 'RZP-TEST-33910', createdAt: minutesAgoIso(84) },
    { id: 'pay_903', restaurantId: spiceGardenId, orderId: 'ord_1035', orderNumber: 'SG-1035', tableNumber: 6, method: PaymentMethod.CASH, amount: 660.45, status: 'CAPTURED', idempotencyKey: 'seed_pay_903', reference: 'CASH-DESK-118', createdAt: minutesAgoIso(158) },
  ];

  const customers: CustomerRecord[] = [
    { id: 'cust_1', restaurantId: spiceGardenId, name: 'Neha Kapoor', phone: '+91 98100 22341', visits: 7, totalSpent: 5840, lastVisitAt: minutesAgoIso(48) },
    { id: 'cust_2', restaurantId: spiceGardenId, name: 'Siddharth Joshi', phone: '+91 98201 77412', visits: 4, totalSpent: 3420, lastVisitAt: minutesAgoIso(160) },
    { id: 'cust_3', restaurantId: spiceGardenId, name: 'Meera Iyer', phone: '+91 99104 51209', visits: 11, totalSpent: 9810, lastVisitAt: minutesAgoIso(60 * 22) },
    { id: 'cust_4', restaurantId: spiceGardenId, name: 'Kabir Malhotra', phone: '+91 98711 90432', visits: 3, totalSpent: 2180, lastVisitAt: minutesAgoIso(60 * 48) },
  ];

  const feedback: FeedbackEntry[] = [
    { id: 'fb_1', restaurantId: spiceGardenId, orderId: 'ord_1037', tableNumber: 2, rating: 5, comment: 'Mutton Biryani came steaming hot and QR ordering was super quick.', createdAt: minutesAgoIso(42) },
    { id: 'fb_2', restaurantId: spiceGardenId, orderId: 'ord_1036', tableNumber: 4, rating: 4, comment: 'Loved the Paneer Butter Masala and warm brownie.', createdAt: minutesAgoIso(80) },
    { id: 'fb_3', restaurantId: spiceGardenId, tableNumber: 6, rating: 5, comment: 'Great ambience and attentive staff.', createdAt: minutesAgoIso(60 * 18) },
  ];

  const auditLogs: AuditLogEntry[] = [
    { id: 'aud_1', restaurantId: spiceGardenId, actorName: 'Priya Sharma', actorRole: 'RESTAURANT_ADMIN', action: 'Menu Initialized', details: 'Published 27 items across 7 categories for Spice Garden.', createdAt: minutesAgoIso(60 * 12) },
    { id: 'aud_2', restaurantId: spiceGardenId, actorName: 'Priya Sharma', actorRole: 'RESTAURANT_ADMIN', action: 'QR Tokens Issued', details: 'Generated cryptographically signed QR tokens for Tables 1–10.', createdAt: minutesAgoIso(60 * 10) },
    { id: 'aud_3', restaurantId: spiceGardenId, actorName: 'Rohan Verma', actorRole: 'WAITER', action: 'Order Submitted', details: 'Sent SG-1040 for Window 3 to kitchen stations.', createdAt: minutesAgoIso(11) },
  ];

  const baseDailyPattern = [14200, 16800, 15400, 19200, 22600, 28900, 31400, 15800, 18400, 17900, 21500, 24800, 29700, 26300];
  const spiceDailySales: HistoricalDaySale[] = baseDailyPattern.map((rev, idx) => {
    const d = new Date(Date.now() - (13 - idx) * 86_400_000);
    const totalOrd = Math.round(rev / 610);
    const qrOrd = Math.round(totalOrd * 0.62);
    return {
      date: d.toISOString().slice(0, 10),
      label: d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric' }),
      revenue: rev,
      orders: totalOrd,
      qrOrders: qrOrd,
      waiterOrders: totalOrd - qrOrd,
    };
  });

  const bombayDailySales: HistoricalDaySale[] = baseDailyPattern.slice(7).map((rev, idx) => {
    const d = new Date(Date.now() - (6 - idx) * 86_400_000);
    const scaled = Math.round(rev * 0.52);
    const totalOrd = Math.round(scaled / 540);
    return {
      date: d.toISOString().slice(0, 10),
      label: d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric' }),
      revenue: scaled,
      orders: totalOrd,
      qrOrders: Math.round(totalOrd * 0.58),
      waiterOrders: totalOrd - Math.round(totalOrd * 0.58),
    };
  });

  // Update timestamp marker cleanly
  void nowIso;

  return {
    restaurants,
    staff,
    categories,
    menuItems,
    tables,
    orders,
    payments,
    customers,
    feedback,
    auditLogs,
    historicalSales: {
      [spiceGardenId]: spiceDailySales,
      [bombayBistroId]: bombayDailySales,
    },
  };
}
