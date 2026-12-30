import {
  AuditLogEntry,
  BillingSettings,
  CustomerRecord,
  DiningTable,
  FeedbackEntry,
  HistoricalDaySale,
  Invoice,
  InvoiceStatus,
  KitchenStation,
  MenuCategory,
  MenuItem,
  Order,
  OrderSource,
  OrderStatus,
  Payment,
  PaymentMethod,
  PaymentStatus,
  PrinterConfig,
  Restaurant,
  StaffMember,
  TableStatus,
  UserRole,
} from '../src/types/restaurant.ts';
import { calculateInvoiceTotals, formatInvoiceNumber, getBusinessDateKey, getFiscalYearCode } from '../src/lib/money.ts';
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
  billingSettings: Record<string, BillingSettings>;
  printerConfigs: Record<string, PrinterConfig>;
  invoices: Invoice[];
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
          id: 'staff_owner_sg',
          restaurantId: spiceGardenId,
          name: 'Vikramaditya Singh',
          email: 'owner@demo.com',
          role: UserRole.RESTAURANT_OWNER,
          active: true,
          assignedTableNumbers: [],
          passwordHash: demoPasswordHash,
          createdAt: minutesAgoIso(60 * 24 * 85),
        },
        {
          id: 'staff_cashier_sg',
          restaurantId: spiceGardenId,
          name: 'Neha Kapoor',
          email: 'cashier@demo.com',
          role: UserRole.CASHIER,
          active: true,
          assignedTableNumbers: [],
          passwordHash: demoPasswordHash,
          createdAt: minutesAgoIso(60 * 24 * 45),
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
    return {
      id: `tbl_sg_${num}`,
      restaurantId: spiceGardenId,
      number: num,
      label: num <= 4 ? `Window ${num}` : num <= 8 ? `Main Hall ${num}` : `Booth ${num}`,
      capacity: num % 2 === 0 ? 4 : num === 9 ? 6 : 2,
      qrToken: initialTokens[idx],
      status: TableStatus.AVAILABLE,
      assignedWaiterId: num <= 6 ? 'staff_waiter_sg' : 'staff_waiter_sg2',
    };
  });

  tables.push(
    { id: 'tbl_bb_1', restaurantId: bombayBistroId, number: 1, label: 'Terrace 1', capacity: 4, qrToken: generateQrToken(), status: TableStatus.AVAILABLE },
    { id: 'tbl_bb_2', restaurantId: bombayBistroId, number: 2, label: 'Corner 2', capacity: 2, qrToken: generateQrToken(), status: TableStatus.AVAILABLE }
  );

  const fiscalYear = getFiscalYearCode();
  const businessDate = getBusinessDateKey();

  const billingSettings: Record<string, BillingSettings> = {
    [spiceGardenId]: {
      restaurantId: spiceGardenId,
      paperWidth: '80mm',
      legalName: 'Spice Garden Hospitality Pvt. Ltd.',
      address: 'Block B-14, Inner Circle, Connaught Place, New Delhi 110001',
      phone: '+91 11 4100 8820',
      email: 'billing@spicegarden.demo',
      gstin: '07AABCS1429B1Z1',
      taxLabel: 'GST',
      taxRate: 5,
      splitGst: true,
      taxInclusive: false,
      serviceChargeRate: 0,
      invoicePrefix: 'INV',
      invoiceWorkflowMode: 'PAID_ONLY',
      footerMessage: 'Thank you for dining at Spice Garden! Visit again soon.',
      showLogo: true,
      showGstin: true,
      showOrderRefs: true,
      showTaxBreakdown: true,
      showPaymentDetails: true,
      compactMode: false,
      autoPrintOnPayment: false,
      updatedAt: nowIso,
    },
    [bombayBistroId]: {
      restaurantId: bombayBistroId,
      paperWidth: '58mm',
      legalName: 'Bombay Bistro Foods LLP',
      address: '16th Road, Pali Hill, Bandra West, Mumbai 400050',
      phone: '+91 22 2600 4412',
      email: 'accounts@bombaybistro.demo',
      gstin: '27AADCB2230M1Z2',
      taxLabel: 'GST',
      taxRate: 5,
      splitGst: true,
      taxInclusive: false,
      serviceChargeRate: 0,
      invoicePrefix: 'BB',
      invoiceWorkflowMode: 'PAID_ONLY',
      footerMessage: 'Thank you for visiting Bombay Bistro!',
      showLogo: true,
      showGstin: true,
      showOrderRefs: true,
      showTaxBreakdown: true,
      showPaymentDetails: true,
      compactMode: true,
      autoPrintOnPayment: false,
      updatedAt: nowIso,
    },
  };

  const printerConfigs: Record<string, PrinterConfig> = {
    [spiceGardenId]: {
      restaurantId: spiceGardenId,
      printerName: 'Counter Thermal RP-80 (Demo)',
      connectionType: 'BROWSER',
      bridgeUrl: 'http://127.0.0.1:9100/print',
      paperWidth: '80mm',
      encoding: 'UTF-8',
      printDensity: 8,
      autoPrint: false,
      cutPaper: true,
      openCashDrawer: false,
      copies: 1,
      updatedAt: nowIso,
    },
    [bombayBistroId]: {
      restaurantId: bombayBistroId,
      printerName: 'Bandra Mini 58mm (Demo)',
      connectionType: 'BROWSER',
      bridgeUrl: 'http://127.0.0.1:9100/print',
      paperWidth: '58mm',
      encoding: 'UTF-8',
      printDensity: 9,
      autoPrint: false,
      cutPaper: true,
      openCashDrawer: false,
      copies: 1,
      updatedAt: nowIso,
    },
  };

  const orders: Order[] = [];
  const payments: Payment[] = [];
  const invoices: Invoice[] = [];
  const customers: CustomerRecord[] = [];
  const feedback: FeedbackEntry[] = [];
  const auditLogs: AuditLogEntry[] = [];

  if (demoEnabled) {
    // Seed 3 realistic completed/paid orders with invoices + 2 open unpaid orders on Table 2 for combined table billing demo
    const demoOrd1Items = [
      { menuItemId: 'item_paneer_tikka', name: 'Paneer Tikka', unitPrice: 220, quantity: 2, isVeg: true, station: KitchenStation.TANDOOR },
      { menuItemId: 'item_dal_makhani', name: 'Dal Makhani', unitPrice: 190, quantity: 1, isVeg: true, station: KitchenStation.MAIN },
      { menuItemId: 'item_masala_chai', name: 'Masala Chai', unitPrice: 30, quantity: 2, isVeg: true, station: KitchenStation.BEVERAGE },
    ];
    const t1 = calculateInvoiceTotals(demoOrd1Items, { taxRatePercent: 5, splitGst: true });
    const ord1At = minutesAgoIso(180);
    orders.push({
      id: 'ord_demo_sg_1001',
      restaurantId: spiceGardenId,
      orderNumber: 'SG-0901',
      sequenceNumber: 901,
      businessDate,
      tableId: 'tbl_sg_1',
      tableNumber: 1,
      tableLabel: 'Window 1',
      source: OrderSource.QR,
      createdBy: 'Guest (QR)',
      items: demoOrd1Items,
      subtotal: t1.subtotal,
      tax: t1.taxTotal,
      discount: 0,
      total: t1.grandTotal,
      status: OrderStatus.COMPLETED,
      paymentStatus: PaymentStatus.PAID,
      paymentMethod: PaymentMethod.UPI,
      paymentReference: 'UPI-418920',
      archived: false,
      history: [
        { status: OrderStatus.PENDING, changedBy: 'Guest (QR)', at: ord1At },
        { status: OrderStatus.COMPLETED, changedBy: 'Priya Sharma', at: minutesAgoIso(145) },
      ],
      createdAt: ord1At,
      updatedAt: minutesAgoIso(145),
    });
    payments.push({
      id: 'pay_demo_sg_1',
      restaurantId: spiceGardenId,
      orderId: 'ord_demo_sg_1001',
      orderNumber: 'SG-0901',
      tableNumber: 1,
      method: PaymentMethod.UPI,
      amount: t1.grandTotal,
      status: 'CAPTURED',
      idempotencyKey: 'seed_pay_sg_1',
      reference: 'UPI-418920',
      createdAt: minutesAgoIso(145),
    });
    invoices.push({
      id: 'inv_sg_seed_9a4c2f81b3e7',
      restaurantId: spiceGardenId,
      invoiceNumber: formatInvoiceNumber('spice-garden', 'INV', 1, fiscalYear),
      sequenceNumber: 1,
      fiscalYear,
      status: InvoiceStatus.FINALIZED,
      isProforma: false,
      isTableSessionBill: false,
      tableId: 'tbl_sg_1',
      tableNumber: 1,
      tableLabel: 'Window 1',
      orderIds: ['ord_demo_sg_1001'],
      orderNumbers: ['SG-0901'],
      items: demoOrd1Items.map((l) => ({
        menuItemId: l.menuItemId,
        name: l.name,
        quantity: l.quantity,
        unitPrice: l.unitPrice,
        lineTotal: l.unitPrice * l.quantity,
        orderNumber: 'SG-0901',
      })),
      subtotal: t1.subtotal,
      discountAmount: 0,
      taxableAmount: t1.taxableAmount,
      serviceCharge: 0,
      cgst: t1.cgst,
      sgst: t1.sgst,
      taxTotal: t1.taxTotal,
      taxRate: 5,
      taxInclusive: false,
      roundingAdjustment: 0,
      grandTotal: t1.grandTotal,
      paymentMethod: PaymentMethod.UPI,
      paymentStatus: PaymentStatus.PAID,
      paymentReference: 'UPI-418920',
      paidAt: minutesAgoIso(145),
      snapshot: {
        legalName: billingSettings[spiceGardenId].legalName,
        displayName: 'Spice Garden',
        address: billingSettings[spiceGardenId].address,
        phone: billingSettings[spiceGardenId].phone,
        email: billingSettings[spiceGardenId].email,
        gstin: billingSettings[spiceGardenId].gstin,
        footerMessage: billingSettings[spiceGardenId].footerMessage,
        paperWidth: '80mm',
        taxLabel: 'GST',
        splitGst: true,
        showLogo: true,
        showGstin: true,
        showOrderRefs: true,
        showTaxBreakdown: true,
        showPaymentDetails: true,
        compactMode: false,
        currencySymbol: '₹',
      },
      printCount: 1,
      lastPrintedAt: minutesAgoIso(144),
      lastPrintedBy: 'Neha Kapoor',
      issuedBy: 'Neha Kapoor',
      issuedAt: minutesAgoIso(145),
      updatedAt: minutesAgoIso(144),
    });

    const demoOrd2Items = [
      { menuItemId: 'item_butter_chicken', name: 'Butter Chicken', unitPrice: 290, quantity: 1, isVeg: false, station: KitchenStation.MAIN },
      { menuItemId: 'item_chicken_biryani', name: 'Chicken Biryani', unitPrice: 240, quantity: 2, isVeg: false, station: KitchenStation.MAIN },
      { menuItemId: 'item_fresh_lime_soda', name: 'Fresh Lime Soda', unitPrice: 70, quantity: 2, isVeg: true, station: KitchenStation.BEVERAGE },
    ];
    const t2 = calculateInvoiceTotals(demoOrd2Items, { taxRatePercent: 5, discountPercent: 10, splitGst: true });
    orders.push({
      id: 'ord_demo_sg_1002',
      restaurantId: spiceGardenId,
      orderNumber: 'SG-0902',
      sequenceNumber: 902,
      businessDate,
      tableId: 'tbl_sg_3',
      tableNumber: 3,
      tableLabel: 'Window 3',
      source: OrderSource.WAITER,
      createdBy: 'Rohan Verma',
      items: demoOrd2Items,
      subtotal: t2.subtotal,
      tax: t2.taxTotal,
      discount: t2.discountAmount,
      total: t2.grandTotal,
      status: OrderStatus.COMPLETED,
      paymentStatus: PaymentStatus.PAID,
      paymentMethod: PaymentMethod.CARD,
      paymentReference: 'CARD-882419',
      archived: false,
      history: [
        { status: OrderStatus.PENDING, changedBy: 'Rohan Verma', at: minutesAgoIso(120) },
        { status: OrderStatus.COMPLETED, changedBy: 'Priya Sharma', at: minutesAgoIso(85) },
      ],
      createdAt: minutesAgoIso(120),
      updatedAt: minutesAgoIso(85),
    });
    payments.push({
      id: 'pay_demo_sg_2',
      restaurantId: spiceGardenId,
      orderId: 'ord_demo_sg_1002',
      orderNumber: 'SG-0902',
      tableNumber: 3,
      method: PaymentMethod.CARD,
      amount: t2.grandTotal,
      status: 'CAPTURED',
      idempotencyKey: 'seed_pay_sg_2',
      reference: 'CARD-882419',
      createdAt: minutesAgoIso(85),
    });
    invoices.push({
      id: 'inv_sg_seed_3c7e1a59d2f4',
      restaurantId: spiceGardenId,
      invoiceNumber: formatInvoiceNumber('spice-garden', 'INV', 2, fiscalYear),
      sequenceNumber: 2,
      fiscalYear,
      status: InvoiceStatus.FINALIZED,
      isProforma: false,
      isTableSessionBill: false,
      tableId: 'tbl_sg_3',
      tableNumber: 3,
      tableLabel: 'Window 3',
      orderIds: ['ord_demo_sg_1002'],
      orderNumbers: ['SG-0902'],
      items: demoOrd2Items.map((l) => ({
        menuItemId: l.menuItemId,
        name: l.name,
        quantity: l.quantity,
        unitPrice: l.unitPrice,
        lineTotal: l.unitPrice * l.quantity,
        orderNumber: 'SG-0902',
      })),
      subtotal: t2.subtotal,
      discountAmount: t2.discountAmount,
      discountLabel: 'Weekday 10%',
      taxableAmount: t2.taxableAmount,
      serviceCharge: 0,
      cgst: t2.cgst,
      sgst: t2.sgst,
      taxTotal: t2.taxTotal,
      taxRate: 5,
      taxInclusive: false,
      roundingAdjustment: 0,
      grandTotal: t2.grandTotal,
      paymentMethod: PaymentMethod.CARD,
      paymentStatus: PaymentStatus.PAID,
      paymentReference: 'CARD-882419',
      paidAt: minutesAgoIso(85),
      snapshot: {
        legalName: billingSettings[spiceGardenId].legalName,
        displayName: 'Spice Garden',
        address: billingSettings[spiceGardenId].address,
        phone: billingSettings[spiceGardenId].phone,
        email: billingSettings[spiceGardenId].email,
        gstin: billingSettings[spiceGardenId].gstin,
        footerMessage: billingSettings[spiceGardenId].footerMessage,
        paperWidth: '80mm',
        taxLabel: 'GST',
        splitGst: true,
        showLogo: true,
        showGstin: true,
        showOrderRefs: true,
        showTaxBreakdown: true,
        showPaymentDetails: true,
        compactMode: false,
        currencySymbol: '₹',
      },
      printCount: 2,
      lastPrintedAt: minutesAgoIso(82),
      lastPrintedBy: 'Neha Kapoor',
      issuedBy: 'Neha Kapoor',
      issuedAt: minutesAgoIso(85),
      updatedAt: minutesAgoIso(82),
    });

    // Multi-order active unpaid session on Table 2 (Window 2) for combined table billing demo
    const table2 = tables.find((t) => t.id === 'tbl_sg_2');
    if (table2) {
      table2.status = TableStatus.BILL_REQUESTED;
      table2.sessionId = 'sess_demo_t2';
      table2.sessionStartedAt = minutesAgoIso(45);
    }
    const t2OrdAItems = [
      { menuItemId: 'item_chicken_tikka', name: 'Chicken Tikka', unitPrice: 260, quantity: 1, isVeg: false, station: KitchenStation.TANDOOR },
      { menuItemId: 'item_crispy_corn', name: 'Crispy Corn', unitPrice: 160, quantity: 1, isVeg: true, station: KitchenStation.CHINESE },
    ];
    const t2OrdATot = calculateInvoiceTotals(t2OrdAItems, { taxRatePercent: 5, splitGst: true });
    orders.push({
      id: 'ord_demo_sg_1003',
      restaurantId: spiceGardenId,
      orderNumber: 'SG-0903',
      sequenceNumber: 903,
      businessDate,
      tableId: 'tbl_sg_2',
      tableNumber: 2,
      tableLabel: 'Window 2',
      source: OrderSource.QR,
      createdBy: 'Guest (QR)',
      items: t2OrdAItems,
      subtotal: t2OrdATot.subtotal,
      tax: t2OrdATot.taxTotal,
      discount: 0,
      total: t2OrdATot.grandTotal,
      status: OrderStatus.SERVED,
      paymentStatus: PaymentStatus.UNPAID,
      archived: false,
      history: [
        { status: OrderStatus.PENDING, changedBy: 'Guest (QR)', at: minutesAgoIso(45) },
        { status: OrderStatus.SERVED, changedBy: 'Rohan Verma', at: minutesAgoIso(25) },
      ],
      createdAt: minutesAgoIso(45),
      updatedAt: minutesAgoIso(25),
    });

    const t2OrdBItems = [
      { menuItemId: 'item_paneer_butter_masala', name: 'Paneer Butter Masala', unitPrice: 240, quantity: 1, isVeg: true, station: KitchenStation.MAIN },
      { menuItemId: 'item_veg_hakka_noodles', name: 'Veg Hakka Noodles', unitPrice: 160, quantity: 1, isVeg: true, station: KitchenStation.CHINESE },
      { menuItemId: 'item_gulab_jamun', name: 'Gulab Jamun', unitPrice: 60, quantity: 2, isVeg: true, station: KitchenStation.DESSERT },
    ];
    const t2OrdBTot = calculateInvoiceTotals(t2OrdBItems, { taxRatePercent: 5, splitGst: true });
    orders.push({
      id: 'ord_demo_sg_1004',
      restaurantId: spiceGardenId,
      orderNumber: 'SG-0904',
      sequenceNumber: 904,
      businessDate,
      tableId: 'tbl_sg_2',
      tableNumber: 2,
      tableLabel: 'Window 2',
      source: OrderSource.WAITER,
      createdBy: 'Rohan Verma',
      items: t2OrdBItems,
      subtotal: t2OrdBTot.subtotal,
      tax: t2OrdBTot.taxTotal,
      discount: 0,
      total: t2OrdBTot.grandTotal,
      status: OrderStatus.SERVED,
      paymentStatus: PaymentStatus.UNPAID,
      archived: false,
      history: [
        { status: OrderStatus.PENDING, changedBy: 'Rohan Verma', at: minutesAgoIso(22) },
        { status: OrderStatus.SERVED, changedBy: 'Rohan Verma', at: minutesAgoIso(8) },
      ],
      createdAt: minutesAgoIso(22),
      updatedAt: minutesAgoIso(8),
    });

    // Secondary tenant (Bombay Bistro) seeded order & invoice for cross-tenant isolation testing
    const bbItems = [
      { menuItemId: 'item_bb_ghee_roast', name: 'Paneer Ghee Roast', unitPrice: 295, quantity: 2, isVeg: true, station: KitchenStation.MAIN },
      { menuItemId: 'item_bb_bun_maska', name: 'Bun Maska & Chai', unitPrice: 110, quantity: 2, isVeg: true, station: KitchenStation.BEVERAGE },
    ];
    const bbTot = calculateInvoiceTotals(bbItems, { taxRatePercent: 5, splitGst: true });
    orders.push({
      id: 'ord_demo_bb_1001',
      restaurantId: bombayBistroId,
      orderNumber: 'BB-0901',
      sequenceNumber: 901,
      businessDate,
      tableId: 'tbl_bb_1',
      tableNumber: 1,
      tableLabel: 'Terrace 1',
      source: OrderSource.QR,
      createdBy: 'Guest (QR)',
      items: bbItems,
      subtotal: bbTot.subtotal,
      tax: bbTot.taxTotal,
      discount: 0,
      total: bbTot.grandTotal,
      status: OrderStatus.COMPLETED,
      paymentStatus: PaymentStatus.PAID,
      paymentMethod: PaymentMethod.CASH,
      paymentReference: 'CASH-20411',
      archived: false,
      history: [
        { status: OrderStatus.PENDING, changedBy: 'Guest (QR)', at: minutesAgoIso(90) },
        { status: OrderStatus.COMPLETED, changedBy: 'Bombay Admin', at: minutesAgoIso(60) },
      ],
      createdAt: minutesAgoIso(90),
      updatedAt: minutesAgoIso(60),
    });
    invoices.push({
      id: 'inv_bb_seed_7f2b9e41c6a8',
      restaurantId: bombayBistroId,
      invoiceNumber: formatInvoiceNumber('bombay-bistro', 'BB', 1, fiscalYear),
      sequenceNumber: 1,
      fiscalYear,
      status: InvoiceStatus.FINALIZED,
      isProforma: false,
      isTableSessionBill: false,
      tableId: 'tbl_bb_1',
      tableNumber: 1,
      tableLabel: 'Terrace 1',
      orderIds: ['ord_demo_bb_1001'],
      orderNumbers: ['BB-0901'],
      items: bbItems.map((l) => ({
        menuItemId: l.menuItemId,
        name: l.name,
        quantity: l.quantity,
        unitPrice: l.unitPrice,
        lineTotal: l.unitPrice * l.quantity,
        orderNumber: 'BB-0901',
      })),
      subtotal: bbTot.subtotal,
      discountAmount: 0,
      taxableAmount: bbTot.taxableAmount,
      serviceCharge: 0,
      cgst: bbTot.cgst,
      sgst: bbTot.sgst,
      taxTotal: bbTot.taxTotal,
      taxRate: 5,
      taxInclusive: false,
      roundingAdjustment: 0,
      grandTotal: bbTot.grandTotal,
      paymentMethod: PaymentMethod.CASH,
      paymentStatus: PaymentStatus.PAID,
      paymentReference: 'CASH-20411',
      paidAt: minutesAgoIso(60),
      snapshot: {
        legalName: billingSettings[bombayBistroId].legalName,
        displayName: 'Bombay Bistro',
        address: billingSettings[bombayBistroId].address,
        phone: billingSettings[bombayBistroId].phone,
        email: billingSettings[bombayBistroId].email,
        gstin: billingSettings[bombayBistroId].gstin,
        footerMessage: billingSettings[bombayBistroId].footerMessage,
        paperWidth: '58mm',
        taxLabel: 'GST',
        splitGst: true,
        showLogo: true,
        showGstin: true,
        showOrderRefs: true,
        showTaxBreakdown: true,
        showPaymentDetails: true,
        compactMode: true,
        currencySymbol: '₹',
      },
      printCount: 1,
      lastPrintedAt: minutesAgoIso(59),
      lastPrintedBy: 'Desk Manager',
      issuedBy: 'Desk Manager',
      issuedAt: minutesAgoIso(60),
      updatedAt: minutesAgoIso(59),
    });

    auditLogs.unshift(
      {
        id: 'aud_seed_inv_2',
        restaurantId: spiceGardenId,
        actorName: 'Neha Kapoor',
        actorRole: UserRole.CASHIER,
        action: 'Invoice Issued',
        details: `${invoices[1].invoiceNumber} finalized for ${invoices[1].orderNumbers.join(', ')} — ₹${invoices[1].grandTotal}`,
        createdAt: minutesAgoIso(85),
      },
      {
        id: 'aud_seed_inv_1',
        restaurantId: spiceGardenId,
        actorName: 'Neha Kapoor',
        actorRole: UserRole.CASHIER,
        action: 'Invoice Issued',
        details: `${invoices[0].invoiceNumber} finalized for ${invoices[0].orderNumbers.join(', ')} — ₹${invoices[0].grandTotal}`,
        createdAt: minutesAgoIso(145),
      }
    );
  }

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
      [spiceGardenId]: [],
      [bombayBistroId]: [],
    },
    billingSettings,
    printerConfigs,
    invoices,
  };
}
