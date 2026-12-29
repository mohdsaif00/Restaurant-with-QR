import QRCode from 'qrcode';
import {
  ALLOWED_ORDER_TRANSITIONS,
  KitchenStation,
  OrderSource,
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  TableStatus,
  TERMINAL_ORDER_STATUSES,
  UserRole,
  type AnalyticsSummary,
  type AuditLogEntry,
  type AuthSession,
  type CustomerRecord,
  type DiningTable,
  type FeedbackEntry,
  type HistoricalDaySale,
  type MenuCategory,
  type MenuItem,
  type Order,
  type OrderItem,
  type Payment,
  type Restaurant,
  type StaffMember,
} from '../types/restaurant.ts';
import { calculateOrderTotals, formatOrderNumber, fromMinorUnits, getBusinessDateKey, toMinorUnits } from './money.ts';

const STORAGE_KEY = 'restaurant_os_live_v2';
const SYNC_CHANNEL = 'restaurant_os_live_sync';

export type DemoSyncEvent =
  | { type: 'order:created'; payload: Order }
  | { type: 'order:status_changed'; payload: Order }
  | { type: 'table:updated'; payload: DiningTable };

function broadcastDemoEvent(event: DemoSyncEvent): void {
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel(SYNC_CHANNEL);
      ch.postMessage(event);
      ch.close();
    }
  } catch {
    // ignore if BroadcastChannel is unavailable
  }
}

export function subscribeDemoEvents(handler: (event: DemoSyncEvent) => void): () => void {
  if (typeof BroadcastChannel === 'undefined') return () => {};
  const ch = new BroadcastChannel(SYNC_CHANNEL);
  ch.onmessage = (e: MessageEvent<DemoSyncEvent>) => {
    if (e.data && typeof e.data === 'object' && 'type' in e.data) {
      handler(e.data);
    }
  };
  return () => ch.close();
}

const IMG = {
  paneerTikka: '/src/assets/images/dish_paneer_tikka_1798498503431.jpg',
  butterChicken: '/src/assets/images/dish_butter_chicken_1798498503811.jpg',
  biryani: '/src/assets/images/dish_biryani_pot_1798498503468.jpg',
  noodles: '/src/assets/images/dish_hakka_noodles_1798498504435.jpg',
  pizza: '/src/assets/images/dish_margherita_pizza_1798498505238.jpg',
};

interface DemoDb {
  restaurants: Restaurant[];
  staff: StaffMember[];
  categories: MenuCategory[];
  menuItems: MenuItem[];
  tables: DiningTable[];
  orders: Order[];
  payments: Payment[];
  customers: CustomerRecord[];
  feedback: FeedbackEntry[];
  auditLogs: AuditLogEntry[];
  historicalSales: Record<string, HistoricalDaySale[]>;
  orderSeq: number;
}

function minutesAgoIso(mins: number): string {
  return new Date(Date.now() - mins * 60_000).toISOString();
}

function randToken(prefix: string): string {
  const bytes = new Uint8Array(9);
  crypto.getRandomValues(bytes);
  const chars = Array.from(bytes, (b) => b.toString(36).padStart(2, '0')).join('').slice(0, 12);
  return `${prefix}_${chars}`;
}

function roundMoney(n: number): number {
  return fromMinorUnits(toMinorUnits(n));
}

function createInitialDemoDb(): DemoDb {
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
      demoMode: true,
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
      demoMode: true,
      createdAt: minutesAgoIso(60 * 24 * 45),
    },
  ];

  const staff: StaffMember[] = [
    { id: 'staff_super_admin', restaurantId: spiceGardenId, name: 'Aarav Mehta', email: 'superadmin@demo.com', role: UserRole.SUPER_ADMIN, active: true, assignedTableNumbers: [], createdAt: minutesAgoIso(60 * 24 * 90) },
    { id: 'staff_owner_sg', restaurantId: spiceGardenId, name: 'Kavita Singh', email: 'owner@demo.com', role: UserRole.RESTAURANT_OWNER, active: true, assignedTableNumbers: [], createdAt: minutesAgoIso(60 * 24 * 85) },
    { id: 'staff_admin_sg', restaurantId: spiceGardenId, name: 'Priya Sharma', email: 'admin@demo.com', role: UserRole.RESTAURANT_ADMIN, active: true, assignedTableNumbers: [], createdAt: minutesAgoIso(60 * 24 * 80) },
    { id: 'staff_cashier_sg', restaurantId: spiceGardenId, name: 'Neha Kapoor', email: 'cashier@demo.com', role: UserRole.CASHIER, active: true, assignedTableNumbers: [], createdAt: minutesAgoIso(60 * 24 * 70) },
    { id: 'staff_waiter_sg', restaurantId: spiceGardenId, name: 'Rohan Verma', email: 'waiter@demo.com', role: UserRole.WAITER, active: true, assignedTableNumbers: [1, 2, 3, 4, 5, 6], createdAt: minutesAgoIso(60 * 24 * 60) },
    { id: 'staff_chef_sg', restaurantId: spiceGardenId, name: 'Chef Vikram Nair', email: 'chef@demo.com', role: UserRole.CHEF, active: true, assignedTableNumbers: [], createdAt: minutesAgoIso(60 * 24 * 60) },
    { id: 'staff_waiter_sg2', restaurantId: spiceGardenId, name: 'Ananya Rao', email: 'ananya@spicegarden.demo', role: UserRole.WAITER, active: true, assignedTableNumbers: [7, 8, 9, 10], createdAt: minutesAgoIso(60 * 24 * 35) },
  ];

  const categories: MenuCategory[] = [
    { id: 'cat_starters', restaurantId: spiceGardenId, name: 'Starters', sortOrder: 1, active: true },
    { id: 'cat_main', restaurantId: spiceGardenId, name: 'Main Course', sortOrder: 2, active: true },
    { id: 'cat_biryani', restaurantId: spiceGardenId, name: 'Biryani', sortOrder: 3, active: true },
    { id: 'cat_chinese', restaurantId: spiceGardenId, name: 'Chinese', sortOrder: 4, active: true },
    { id: 'cat_pizza', restaurantId: spiceGardenId, name: 'Pizza & Burgers', sortOrder: 5, active: true },
    { id: 'cat_beverages', restaurantId: spiceGardenId, name: 'Beverages', sortOrder: 6, active: true },
    { id: 'cat_desserts', restaurantId: spiceGardenId, name: 'Desserts', sortOrder: 7, active: true },
    { id: 'cat_bb_plates', restaurantId: bombayBistroId, name: 'Coastal Plates', sortOrder: 1, active: true },
    { id: 'cat_bb_drinks', restaurantId: bombayBistroId, name: 'Irani Cafe', sortOrder: 2, active: true },
  ];

  const menuItems: MenuItem[] = [
    { id: 'item_paneer_tikka', restaurantId: spiceGardenId, categoryId: 'cat_starters', name: 'Paneer Tikka', description: 'Charcoal-grilled cottage cheese marinated in hung curd, Kashmiri chilli, and ajwain with mint chutney.', price: 220, isVeg: true, isBestseller: true, available: true, prepMinutes: 14, station: KitchenStation.TANDOOR, imageUrl: IMG.paneerTikka },
    { id: 'item_veg_spring_roll', restaurantId: spiceGardenId, categoryId: 'cat_starters', name: 'Veg Spring Roll', description: 'Crisp hand-rolled pastry filled with wok-tossed julienned vegetables and sweet garlic dip.', price: 140, isVeg: true, isBestseller: false, available: true, prepMinutes: 10, station: KitchenStation.CHINESE, imageUrl: IMG.noodles },
    { id: 'item_chicken_tikka', restaurantId: spiceGardenId, categoryId: 'cat_starters', name: 'Chicken Tikka', description: 'Smoky boneless chicken morsels roasted in our brass tandoor with toasted cumin and lime.', price: 260, isVeg: false, isBestseller: true, available: true, prepMinutes: 16, station: KitchenStation.TANDOOR, imageUrl: IMG.paneerTikka },
    { id: 'item_crispy_corn', restaurantId: spiceGardenId, categoryId: 'cat_starters', name: 'Crispy Corn', description: 'Golden sweet corn kernels tossed with cracked pepper, scallion, and tangy chaat spice.', price: 160, isVeg: true, isBestseller: false, available: true, prepMinutes: 10, station: KitchenStation.CHINESE, imageUrl: IMG.paneerTikka },
    { id: 'item_paneer_butter_masala', restaurantId: spiceGardenId, categoryId: 'cat_main', name: 'Paneer Butter Masala', description: 'Velvety tomato-cashew gravy finished with cultured butter, kasuri methi, and soft paneer cubes.', price: 240, isVeg: true, isBestseller: true, available: true, prepMinutes: 16, station: KitchenStation.MAIN, imageUrl: IMG.butterChicken },
    { id: 'item_dal_makhani', restaurantId: spiceGardenId, categoryId: 'cat_main', name: 'Dal Makhani', description: 'Whole black lentils slow-simmered for 18 hours over live embers with cream and white butter.', price: 190, isVeg: true, isBestseller: true, available: true, prepMinutes: 12, station: KitchenStation.MAIN, imageUrl: IMG.butterChicken },
    { id: 'item_kadai_paneer', restaurantId: spiceGardenId, categoryId: 'cat_main', name: 'Kadai Paneer', description: 'Fresh paneer tossed in an iron wok with roasted coriander seeds, bell peppers, and ginger.', price: 230, isVeg: true, isBestseller: false, available: true, prepMinutes: 15, station: KitchenStation.MAIN, imageUrl: IMG.butterChicken },
    { id: 'item_butter_chicken', restaurantId: spiceGardenId, categoryId: 'cat_main', name: 'Butter Chicken', description: 'Tandoor-charred chicken simmered in rich smoked tomato makhani sauce and fresh cream.', price: 290, isVeg: false, isBestseller: true, available: true, prepMinutes: 18, station: KitchenStation.MAIN, imageUrl: IMG.butterChicken },
    { id: 'item_shahi_paneer', restaurantId: spiceGardenId, categoryId: 'cat_main', name: 'Shahi Paneer', description: 'Royal cardamom-saffron almond reduction enveloping delicately spiced paneer.', price: 250, isVeg: true, isBestseller: false, available: true, prepMinutes: 16, station: KitchenStation.MAIN, imageUrl: IMG.butterChicken },
    { id: 'item_veg_biryani', restaurantId: spiceGardenId, categoryId: 'cat_biryani', name: 'Veg Biryani', description: 'Aged basmati layered with seasonal vegetables, rose water, fried onions, and house raita.', price: 180, isVeg: true, isBestseller: false, available: true, prepMinutes: 18, station: KitchenStation.MAIN, imageUrl: IMG.biryani },
    { id: 'item_chicken_biryani', restaurantId: spiceGardenId, categoryId: 'cat_biryani', name: 'Chicken Biryani', description: 'Dum-sealed saffron clay pot biryani with spiced chicken, caramelized shallots, and mint.', price: 240, isVeg: false, isBestseller: true, available: true, prepMinutes: 20, station: KitchenStation.MAIN, imageUrl: IMG.biryani },
    { id: 'item_mutton_biryani', restaurantId: spiceGardenId, categoryId: 'cat_biryani', name: 'Mutton Biryani', description: 'Slow-braised goat cuts steamed under flaky pastry with whole garam masala and saffron rice.', price: 320, isVeg: false, isBestseller: true, available: true, prepMinutes: 25, station: KitchenStation.MAIN, imageUrl: IMG.biryani },
    { id: 'item_veg_hakka_noodles', restaurantId: spiceGardenId, categoryId: 'cat_chinese', name: 'Veg Hakka Noodles', description: 'High-flame wok noodles tossed with crisp peppers, cabbage, light soy, and white pepper.', price: 160, isVeg: true, isBestseller: true, available: true, prepMinutes: 12, station: KitchenStation.CHINESE, imageUrl: IMG.noodles },
    { id: 'item_chicken_noodles', restaurantId: spiceGardenId, categoryId: 'cat_chinese', name: 'Chicken Noodles', description: 'Smoky street-style noodles stir-fried with shredded chicken, garlic, and spring onion greens.', price: 210, isVeg: false, isBestseller: false, available: true, prepMinutes: 14, station: KitchenStation.CHINESE, imageUrl: IMG.noodles },
    { id: 'item_veg_fried_rice', restaurantId: spiceGardenId, categoryId: 'cat_chinese', name: 'Veg Fried Rice', description: 'Fragrant jasmine rice flash-tossed with diced carrots, beans, sesame oil, and burnt garlic.', price: 150, isVeg: true, isBestseller: false, available: true, prepMinutes: 10, station: KitchenStation.CHINESE, imageUrl: IMG.noodles },
    { id: 'item_chilli_paneer', restaurantId: spiceGardenId, categoryId: 'cat_chinese', name: 'Chilli Paneer', description: 'Crisp cottage cheese tossed in dark soy, fiery green chillies, garlic, and bell peppers.', price: 210, isVeg: true, isBestseller: true, available: true, prepMinutes: 13, station: KitchenStation.CHINESE, imageUrl: IMG.noodles },
    { id: 'item_margherita_pizza', restaurantId: spiceGardenId, categoryId: 'cat_pizza', name: 'Margherita Pizza', description: 'Blistered wood-fired sourdough crust, San Marzano tomato, fresh mozzarella, and sweet basil.', price: 199, isVeg: true, isBestseller: true, available: true, prepMinutes: 15, station: KitchenStation.PIZZA, imageUrl: IMG.pizza },
    { id: 'item_farmhouse_pizza', restaurantId: spiceGardenId, categoryId: 'cat_pizza', name: 'Farmhouse Pizza', description: 'Loaded with fire-roasted peppers, olives, wild mushrooms, onions, and aged mozzarella.', price: 279, isVeg: true, isBestseller: false, available: true, prepMinutes: 16, station: KitchenStation.PIZZA, imageUrl: IMG.pizza },
    { id: 'item_veg_burger', restaurantId: spiceGardenId, categoryId: 'cat_pizza', name: 'Veg Burger', description: 'Crisp herb-potato patty, house chipotle aioli, pickled gherkins, and toasted brioche bun.', price: 99, isVeg: true, isBestseller: false, available: true, prepMinutes: 10, station: KitchenStation.PIZZA, imageUrl: IMG.pizza },
    { id: 'item_chicken_burger', restaurantId: spiceGardenId, categoryId: 'cat_pizza', name: 'Chicken Burger', description: 'Buttermilk-crisp chicken fillet with melted cheddar, crisp slaw, and smoked garlic mayo.', price: 149, isVeg: false, isBestseller: true, available: true, prepMinutes: 12, station: KitchenStation.PIZZA, imageUrl: IMG.pizza },
    { id: 'item_cold_coffee', restaurantId: spiceGardenId, categoryId: 'cat_beverages', name: 'Cold Coffee', description: 'Slow-brewed espresso whipped over chilled milk, raw sugar, and dark cocoa dusting.', price: 120, isVeg: true, isBestseller: true, available: true, prepMinutes: 5, station: KitchenStation.BEVERAGE },
    { id: 'item_fresh_lime_soda', restaurantId: spiceGardenId, categoryId: 'cat_beverages', name: 'Fresh Lime Soda', description: 'Pressed kagzi lime with sparkling club soda, black salt, and sweet or salted finish.', price: 70, isVeg: true, isBestseller: false, available: true, prepMinutes: 3, station: KitchenStation.BEVERAGE },
    { id: 'item_masala_chai', restaurantId: spiceGardenId, categoryId: 'cat_beverages', name: 'Masala Chai', description: 'Assam CTC tea steeped with crushed green cardamom, fresh ginger, and warm milk.', price: 30, isVeg: true, isBestseller: true, available: true, prepMinutes: 5, station: KitchenStation.BEVERAGE },
    { id: 'item_mineral_water', restaurantId: spiceGardenId, categoryId: 'cat_beverages', name: 'Mineral Water', description: 'Chilled 1L bottled Himalayan spring drinking water.', price: 30, isVeg: true, isBestseller: false, available: true, prepMinutes: 1, station: KitchenStation.BEVERAGE },
    { id: 'item_gulab_jamun', restaurantId: spiceGardenId, categoryId: 'cat_desserts', name: 'Gulab Jamun', description: 'Warm golden milk-solid dumplings soaked in cardamom-rose saffron syrup.', price: 60, isVeg: true, isBestseller: true, available: true, prepMinutes: 5, station: KitchenStation.DESSERT },
    { id: 'item_chocolate_brownie', restaurantId: spiceGardenId, categoryId: 'cat_desserts', name: 'Chocolate Brownie', description: 'Fudgy 70% dark chocolate walnut brownie served warm with molten ganache.', price: 110, isVeg: true, isBestseller: false, available: true, prepMinutes: 6, station: KitchenStation.DESSERT },
    { id: 'item_vanilla_ice_cream', restaurantId: spiceGardenId, categoryId: 'cat_desserts', name: 'Vanilla Ice Cream', description: 'Small-batch Madagascar vanilla bean gelato finished with toasted almond slivers.', price: 80, isVeg: true, isBestseller: false, available: true, prepMinutes: 3, station: KitchenStation.DESSERT },
    { id: 'item_bb_ghee_roast', restaurantId: bombayBistroId, categoryId: 'cat_bb_plates', name: 'Paneer Ghee Roast', description: 'Kundapur-spiced cottage cheese roasted in clarified butter with flaky Malabar parotta.', price: 295, isVeg: true, isBestseller: true, available: true, prepMinutes: 15, station: KitchenStation.MAIN, imageUrl: IMG.butterChicken },
    { id: 'item_bb_bun_maska', restaurantId: bombayBistroId, categoryId: 'cat_bb_drinks', name: 'Bun Maska & Chai', description: 'Warm sweet milk bun slathered with whipped white butter alongside Irani cutting chai.', price: 110, isVeg: true, isBestseller: true, available: true, prepMinutes: 6, station: KitchenStation.BEVERAGE },
  ];

  const tokens = [
    'sg_t1_9kF2mQ7pX4vR',
    'sg_t2_3wN8cL5zH1yT',
    'sg_t3_6bV4jD2sP9qM',
    'sg_t4_8xR5nK1vW3mZ',
    'sg_t5_4pL9tC6yQ2dB',
    'sg_t6_7hM3wJ8rF5kN',
    'sg_t7_2qG6bV4xS9cL',
    'sg_t8_5yD1pN7kT3mR',
    'sg_t9_9cB4hF2jW6qV',
    'sg_t10_3mK8sL5nP1yT',
  ];

  const tables: DiningTable[] = Array.from({ length: 10 }, (_, idx) => {
    const num = idx + 1;
    return {
      id: `tbl_sg_${num}`,
      restaurantId: spiceGardenId,
      number: num,
      label: num <= 4 ? `Window ${num}` : num <= 8 ? `Main Hall ${num}` : `Booth ${num}`,
      capacity: num % 2 === 0 ? 4 : num === 9 ? 6 : 2,
      qrToken: tokens[idx],
      status: TableStatus.AVAILABLE,
      assignedWaiterId: num <= 6 ? 'staff_waiter_sg' : 'staff_waiter_sg2',
    };
  });
  tables.push(
    { id: 'tbl_bb_1', restaurantId: bombayBistroId, number: 1, label: 'Terrace 1', capacity: 4, qrToken: 'bb_t1_4xK9pM2vR7qN', status: TableStatus.AVAILABLE },
    { id: 'tbl_bb_2', restaurantId: bombayBistroId, number: 2, label: 'Corner 2', capacity: 2, qrToken: 'bb_t2_8nL3wC5yH1zT', status: TableStatus.AVAILABLE }
  );

  const orders: Order[] = [];
  const payments: Payment[] = [];
  const customers: CustomerRecord[] = [];
  const feedback: FeedbackEntry[] = [];
  const auditLogs: AuditLogEntry[] = [];
  const historicalSales: Record<string, HistoricalDaySale[]> = {
    [spiceGardenId]: [],
    [bombayBistroId]: [],
  };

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
    historicalSales,
    orderSeq: 1001,
  };
}

function loadDb(): DemoDb {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw) as DemoDb;
  } catch {
    // ignore storage errors
  }
  const initial = createInitialDemoDb();
  saveDb(initial);
  return initial;
}

function saveDb(db: DemoDb): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
  } catch {
    // ignore storage errors
  }
}

function computeAnalytics(db: DemoDb, restaurantId: string): AnalyticsSummary {
  const orders = db.orders.filter(
    (o) => o.restaurantId === restaurantId && o.status !== OrderStatus.CANCELLED
  );
  const tables = db.tables.filter((t) => t.restaurantId === restaurantId);
  const payments = db.payments.filter(
    (p) => p.restaurantId === restaurantId && p.status === 'CAPTURED'
  );
  const menuItems = db.menuItems.filter((m) => m.restaurantId === restaurantId);
  const categories = db.categories.filter((c) => c.restaurantId === restaurantId);
  const hist = db.historicalSales[restaurantId] || [];
  const totalRevenue = roundMoney(
    hist.reduce((s, h) => s + h.revenue, 0) + orders.reduce((s, o) => s + o.total, 0)
  );
  const liveRevenue = orders.reduce((s, o) => s + o.total, 0);

  const itemStats = new Map<string, { name: string; count: number; revenue: number }>();
  const catStats = new Map<string, { name: string; revenue: number; count: number }>();
  const srcStats = new Map<string, { source: string; count: number; revenue: number }>();

  for (const ord of orders) {
    const src = srcStats.get(ord.source) || { source: ord.source, count: 0, revenue: 0 };
    src.count += 1;
    src.revenue = roundMoney(src.revenue + ord.total);
    srcStats.set(ord.source, src);

    for (const line of ord.items) {
      const it = itemStats.get(line.menuItemId) || { name: line.name, count: 0, revenue: 0 };
      it.count += line.quantity;
      it.revenue = roundMoney(it.revenue + line.unitPrice * line.quantity);
      itemStats.set(line.menuItemId, it);

      const menuDef = menuItems.find((m) => m.id === line.menuItemId);
      const catDef = categories.find((c) => c.id === menuDef?.categoryId);
      const catName = catDef?.name || 'Other';
      const cs = catStats.get(catName) || { name: catName, revenue: 0, count: 0 };
      cs.count += line.quantity;
      cs.revenue = roundMoney(cs.revenue + line.unitPrice * line.quantity);
      catStats.set(catName, cs);
    }
  }

  const payStats = new Map<string, { method: string; amount: number; count: number }>();
  for (const p of payments) {
    const cur = payStats.get(p.method) || { method: p.method, amount: 0, count: 0 };
    cur.count += 1;
    cur.amount = roundMoney(cur.amount + p.amount);
    payStats.set(p.method, cur);
  }

  return {
    totalRevenue,
    todaysOrders: orders.length,
    activeTables: tables.filter((t) => t.status !== TableStatus.AVAILABLE).length,
    totalTables: tables.length,
    pendingOrders: orders.filter((o) =>
      [OrderStatus.PENDING, OrderStatus.ACCEPTED, OrderStatus.PREPARING, OrderStatus.READY].includes(
        o.status
      )
    ).length,
    completedOrders: orders.filter((o) => o.status === OrderStatus.COMPLETED).length,
    averageOrderValue: roundMoney(orders.length ? liveRevenue / orders.length : 0),
    dailySales: hist,
    topItems: [...itemStats.values()].sort((a, b) => b.revenue - a.revenue).slice(0, 6),
    categorySales: [...catStats.values()].sort((a, b) => b.revenue - a.revenue),
    sourceBreakdown: [...srcStats.values()],
    paymentBreakdown: [...payStats.values()],
  };
}

function logAudit(db: DemoDb, restaurantId: string, actor: string, role: string, action: string, details: string) {
  db.auditLogs.unshift({
    id: randToken('aud'),
    restaurantId,
    actorName: actor,
    actorRole: role,
    action,
    details,
    createdAt: new Date().toISOString(),
  });
}

function resolveRestId(db: DemoDb, session: AuthSession | null, url: URL): string {
  const reqId = url.searchParams.get('restaurantId');
  if (session?.user.role === UserRole.SUPER_ADMIN && reqId && db.restaurants.some((r) => r.id === reqId)) {
    return reqId;
  }
  return session?.user.restaurantId || db.restaurants[0].id;
}

/**
 * Client-side fallback handler used ONLY when the app is deployed as a static site
 * (e.g. Vercel without server.ts) and /api/* endpoints return a non-JSON 404.
 */
export async function handleStaticDemoRequest<T>(
  path: string,
  options: RequestInit,
  session: AuthSession | null
): Promise<T> {
  const url = new URL(path, window.location.origin);
  const pathname = url.pathname;
  const method = (options.method || 'GET').toUpperCase();
  const body =
    typeof options.body === 'string' && options.body
      ? (JSON.parse(options.body) as Record<string, unknown>)
      : {};
  const db = loadDb();
  const actorName = session?.user.name || 'Demo Admin';
  const actorRole = session?.user.role || UserRole.RESTAURANT_ADMIN;

  // --- AUTH ---
  if (pathname === '/api/auth/login' && method === 'POST') {
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    const staff = db.staff.find((s) => s.email.toLowerCase() === email && s.active);
    if (!staff || password !== 'Demo@12345') {
      throw new Error('Invalid email or password. Use demo password Demo@12345.');
    }
    const rest = db.restaurants.find((r) => r.id === staff.restaurantId) || db.restaurants[0];
    return {
      token: randToken('demo_tok'),
      expiresAt: new Date(Date.now() + 1000 * 60 * 60 * 12).toISOString(),
      user: {
        id: staff.id,
        name: staff.name,
        email: staff.email,
        role: staff.role,
        restaurantId: rest.id,
        restaurantSlug: rest.slug,
        assignedTableNumbers: staff.assignedTableNumbers,
      },
    } as T;
  }

  if (pathname === '/api/auth/logout' && method === 'POST') {
    return { ok: true } as T;
  }

  if (pathname === '/api/auth/me' && method === 'GET') {
    if (!session) throw new Error('Authentication required.');
    return { user: session.user } as T;
  }

  if (pathname === '/api/auth/refresh' && method === 'POST') {
    if (!session) throw new Error('Authentication required.');
    return {
      token: randToken('demo_tok'),
      expiresAt: new Date(Date.now() + 1000 * 60 * 60 * 12).toISOString(),
      user: session.user,
    } as T;
  }

  // --- PUBLIC TABLES & MENU ---
  const tablesMatch = pathname.match(/^\/api\/public\/restaurants\/([^/]+)\/tables$/);
  if (tablesMatch && method === 'GET') {
    const rest = db.restaurants.find((r) => r.slug === tablesMatch[1]);
    if (!rest) throw new Error('Restaurant not found.');
    return {
      restaurant: rest,
      tables: db.tables
        .filter((t) => t.restaurantId === rest.id)
        .sort((a, b) => a.number - b.number)
        .map(({ number, label, capacity, status, qrToken }) => ({
          number,
          label,
          capacity,
          status,
          qrToken,
        })),
    } as T;
  }

  const menuMatch = pathname.match(/^\/api\/public\/menu\/([^/]+)\/([^/]+)$/);
  if (menuMatch && method === 'GET') {
    const rest = db.restaurants.find((r) => r.slug === menuMatch[1]);
    const table = rest && db.tables.find((t) => t.restaurantId === rest.id && t.qrToken === menuMatch[2]);
    if (!rest || !table) throw new Error('Invalid or revoked QR code link.');
    return {
      restaurant: rest,
      table,
      categories: db.categories.filter((c) => c.restaurantId === rest.id && c.active).sort((a, b) => a.sortOrder - b.sortOrder),
      items: db.menuItems.filter((i) => i.restaurantId === rest.id),
      activeOrders: db.orders.filter((o) => o.restaurantId === rest.id && o.tableId === table.id && o.status !== OrderStatus.CANCELLED),
    } as T;
  }

  const menuByNumMatch = pathname.match(/^\/api\/public\/menu-by-number\/([^/]+)\/(\d+)$/);
  if (menuByNumMatch && method === 'GET') {
    const rest = db.restaurants.find((r) => r.slug === menuByNumMatch[1]);
    const num = Number(menuByNumMatch[2]);
    const table = rest && db.tables.find((t) => t.restaurantId === rest.id && t.number === num);
    if (!rest || !table) throw new Error(`Table ${num} was not found.`);
    return {
      restaurant: rest,
      table,
      categories: db.categories.filter((c) => c.restaurantId === rest.id && c.active).sort((a, b) => a.sortOrder - b.sortOrder),
      items: db.menuItems.filter((i) => i.restaurantId === rest.id),
      activeOrders: db.orders.filter((o) => o.restaurantId === rest.id && o.tableId === table.id && o.status !== OrderStatus.CANCELLED),
    } as T;
  }

  // --- CREATE ORDERS (QR OR WAITER) ---
  if ((pathname === '/api/public/orders' || pathname === '/api/ops/orders') && method === 'POST') {
    const isWaiter = pathname === '/api/ops/orders';
    const idemKey = String(body.idempotencyKey || randToken('idem'));
    const prior = db.orders.find((o) => o.idempotencyKey === idemKey);
    if (prior) {
      return { order: prior, duplicate: true } as T;
    }

    const rest = db.restaurants.find((r) => r.slug === String(body.restaurantSlug));
    const table = rest && db.tables.find((t) => t.restaurantId === rest.id && t.qrToken === String(body.tableToken));
    if (!rest || !table) throw new Error('Invalid restaurant or table QR code.');

    const rawItems = Array.isArray(body.items) ? body.items : [];
    const resolved: OrderItem[] = [];
    for (const line of rawItems as Array<{ menuItemId: string; quantity: number; specialInstructions?: string }>) {
      const m = db.menuItems.find((i) => i.id === line.menuItemId && i.restaurantId === rest.id);
      if (!m || !m.available) throw new Error('One or more items are unavailable.');
      const qty = Math.max(1, Math.min(50, Math.floor(Number(line.quantity) || 1)));
      resolved.push({
        menuItemId: m.id,
        name: m.name,
        unitPrice: m.price,
        quantity: qty,
        isVeg: m.isVeg,
        station: m.station,
        specialInstructions: line.specialInstructions,
      });
    }
    const { subtotal, tax, discount, total } = calculateOrderTotals(resolved, rest.taxRate, 0);
    const businessDate = getBusinessDateKey();
    const seq = db.orderSeq++;
    const nowIso = new Date().toISOString();
    const order: Order = {
      id: randToken('ord'),
      restaurantId: rest.id,
      orderNumber: formatOrderNumber(rest.slug, seq),
      sequenceNumber: seq,
      businessDate,
      tableId: table.id,
      tableNumber: table.number,
      tableLabel: table.label,
      source: isWaiter ? OrderSource.WAITER : OrderSource.QR,
      createdBy: isWaiter ? actorName : String(body.customerName || 'Guest (QR)'),
      items: resolved,
      subtotal,
      tax,
      discount,
      total,
      status: OrderStatus.PENDING,
      paymentStatus: PaymentStatus.UNPAID,
      archived: false,
      specialInstructions: body.specialInstructions ? String(body.specialInstructions) : undefined,
      idempotencyKey: idemKey,
      history: [{ status: OrderStatus.PENDING, changedBy: isWaiter ? actorName : 'Guest (QR)', at: nowIso }],
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    db.orders.unshift(order);
    if (table.status === TableStatus.AVAILABLE) table.status = TableStatus.OCCUPIED;
    logAudit(db, rest.id, order.createdBy, order.source, 'Order Created', `${order.orderNumber} for ${table.label}`);
    saveDb(db);
    broadcastDemoEvent({ type: 'order:created', payload: order });
    broadcastDemoEvent({ type: 'table:updated', payload: table });
    return { order, duplicate: false } as T;
  }

  const billMatch = pathname.match(/^\/api\/public\/bill-request\/([^/]+)\/([^/]+)$/);
  if (billMatch && method === 'POST') {
    const rest = db.restaurants.find((r) => r.slug === billMatch[1]);
    const table = rest && db.tables.find((t) => t.restaurantId === rest.id && t.qrToken === billMatch[2]);
    if (!rest || !table) throw new Error('Table not found.');
    table.status = TableStatus.BILL_REQUESTED;
    saveDb(db);
    return { ok: true, table } as T;
  }

  if (pathname === '/api/public/feedback' && method === 'POST') {
    const rest = db.restaurants.find((r) => r.slug === String(body.restaurantSlug));
    const table = rest && db.tables.find((t) => t.restaurantId === rest.id && t.qrToken === String(body.tableToken));
    if (!rest || !table) throw new Error('Invalid table QR code.');
    const entry: FeedbackEntry = {
      id: randToken('fb'),
      restaurantId: rest.id,
      orderId: body.orderId ? String(body.orderId) : undefined,
      tableNumber: table.number,
      rating: Math.max(1, Math.min(5, Number(body.rating) || 5)),
      comment: String(body.comment || ''),
      createdAt: new Date().toISOString(),
    };
    db.feedback.unshift(entry);
    saveDb(db);
    return { feedback: entry } as T;
  }

  // --- OPS ---
  if (pathname === '/api/ops/bootstrap' && method === 'GET') {
    const restId = resolveRestId(db, session, url);
    const rest = db.restaurants.find((r) => r.id === restId) || db.restaurants[0];
    return {
      restaurant: rest,
      categories: db.categories.filter((c) => c.restaurantId === rest.id).sort((a, b) => a.sortOrder - b.sortOrder),
      items: db.menuItems.filter((i) => i.restaurantId === rest.id),
      tables: db.tables.filter((t) => t.restaurantId === rest.id).sort((a, b) => a.number - b.number),
      orders: db.orders.filter((o) => o.restaurantId === rest.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    } as T;
  }

  const upsertSnapshot = (orderId: string, restId: string): Order | undefined => {
    let order = db.orders.find((o) => o.id === orderId && o.restaurantId === restId);
    if (!order && body.orderSnapshot && typeof body.orderSnapshot === 'object') {
      const snap = body.orderSnapshot as Order;
      if (snap.id === orderId && snap.restaurantId === restId) {
        order = { ...snap, history: Array.isArray(snap.history) ? [...snap.history] : [] };
        db.orders.unshift(order);
      }
    }
    return order;
  };

  if ((pathname === '/api/orders' || pathname === '/api/kitchen/orders') && method === 'GET') {
    const restId = resolveRestId(db, session, url);
    const list = db.orders
      .filter((o) => o.restaurantId === restId && (pathname.includes('kitchen') ? !o.archived : true))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return pathname.includes('kitchen')
      ? ({ orders: list } as T)
      : ({ orders: list, total: list.length, page: 1, pageSize: 200 } as T);
  }

  const ordStatusMatch = pathname.match(/^\/api\/(?:ops|kitchen)\/orders\/([^/]+)\/status$/);
  if (ordStatusMatch && method === 'PATCH') {
    const restId = resolveRestId(db, session, url);
    const order = upsertSnapshot(ordStatusMatch[1], restId);
    if (!order) throw new Error('Order not found.');
    const next = body.status as OrderStatus;
    const isAdmin =
      actorRole === UserRole.RESTAURANT_OWNER ||
      actorRole === UserRole.RESTAURANT_ADMIN ||
      actorRole === UserRole.SUPER_ADMIN;
    if (!ALLOWED_ORDER_TRANSITIONS[order.status].includes(next)) {
      if (!isAdmin || TERMINAL_ORDER_STATUSES.includes(order.status)) {
        throw new Error(`Cannot move order from ${order.status} to ${next}.`);
      }
    }
    const reason = typeof body.reason === 'string' && body.reason.trim() ? body.reason.trim() : undefined;
    const nowIso = new Date().toISOString();
    order.status = next;
    order.updatedAt = nowIso;
    if (next === OrderStatus.REJECTED && reason) order.rejectedReason = reason;
    if (next === OrderStatus.CANCELLED && reason) order.cancelledReason = reason;
    order.history.push({ status: next, changedBy: reason ? `${actorName} (${reason})` : actorName, at: nowIso });
    const table = db.tables.find((t) => t.id === order.tableId);
    saveDb(db);
    broadcastDemoEvent({ type: 'order:status_changed', payload: order });
    if (table) broadcastDemoEvent({ type: 'table:updated', payload: table });
    return { order, table } as T;
  }

  const ordRejectCancelMatch = pathname.match(/^\/api\/ops\/orders\/([^/]+)\/(reject|cancel)$/);
  if (ordRejectCancelMatch && method === 'POST') {
    const restId = resolveRestId(db, session, url);
    const order = upsertSnapshot(ordRejectCancelMatch[1], restId);
    if (!order) throw new Error('Order not found.');
    const next = ordRejectCancelMatch[2] === 'reject' ? OrderStatus.REJECTED : OrderStatus.CANCELLED;
    if (TERMINAL_ORDER_STATUSES.includes(order.status)) {
      throw new Error(`Order is already ${order.status}.`);
    }
    const reason = typeof body.reason === 'string' && body.reason.trim() ? body.reason.trim() : undefined;
    const nowIso = new Date().toISOString();
    order.status = next;
    order.updatedAt = nowIso;
    if (next === OrderStatus.REJECTED && reason) order.rejectedReason = reason;
    if (next === OrderStatus.CANCELLED && reason) order.cancelledReason = reason;
    order.history.push({ status: next, changedBy: reason ? `${actorName} (${reason})` : actorName, at: nowIso });
    const table = db.tables.find((t) => t.id === order.tableId);
    saveDb(db);
    broadcastDemoEvent({ type: 'order:status_changed', payload: order });
    return { order, table } as T;
  }

  const ordPayMatch = pathname.match(/^\/api\/ops\/orders\/([^/]+)\/payment$/);
  if (ordPayMatch && method === 'PATCH') {
    const restId = resolveRestId(db, session, url);
    const order = upsertSnapshot(ordPayMatch[1], restId);
    if (!order) throw new Error('Order not found.');
    const payMethod = body.paymentMethod as PaymentMethod | undefined;
    let nextPayStatus = body.paymentStatus as PaymentStatus;
    if (nextPayStatus === PaymentStatus.PAID && payMethod === PaymentMethod.UPI && body.confirmReceived === false) {
      nextPayStatus = PaymentStatus.PENDING;
    }
    const nowIso = new Date().toISOString();
    if (payMethod) order.paymentMethod = payMethod;
    order.paymentStatus = nextPayStatus;
    order.updatedAt = nowIso;
    let payment: Payment | undefined;
    if (nextPayStatus === PaymentStatus.PAID && payMethod) {
      payment = {
        id: randToken('pay'),
        restaurantId: restId,
        orderId: order.id,
        orderNumber: order.orderNumber,
        tableNumber: order.tableNumber,
        method: payMethod,
        amount: order.total,
        status: 'CAPTURED',
        idempotencyKey: String(body.idempotencyKey || `pay_${order.id}_${payMethod}`),
        reference: `${payMethod}-${Math.floor(10000 + Math.random() * 89999)}`,
        createdAt: nowIso,
      };
      db.payments.unshift(payment);
      order.paymentReference = payment.reference;
    }
    order.history.push({
      status: order.status,
      changedBy: `${actorName} (Payment: ${nextPayStatus}${payMethod ? ` via ${payMethod}` : ''})`,
      at: nowIso,
    });
    saveDb(db);
    broadcastDemoEvent({ type: 'order:status_changed', payload: order });
    return { order, payment } as T;
  }

  const ordArchiveMatch = pathname.match(/^\/api\/ops\/orders\/([^/]+)\/archive$/);
  if (ordArchiveMatch && method === 'POST') {
    const restId = resolveRestId(db, session, url);
    const order = upsertSnapshot(ordArchiveMatch[1], restId);
    if (!order) throw new Error('Order not found.');
    const archived = body.archived !== false;
    const nowIso = new Date().toISOString();
    order.archived = archived;
    order.archivedAt = archived ? nowIso : undefined;
    order.archivedBy = archived ? actorName : undefined;
    order.updatedAt = nowIso;
    order.history.push({ status: order.status, changedBy: `${actorName} (${archived ? 'Archived' : 'Restored'})`, at: nowIso });
    saveDb(db);
    broadcastDemoEvent({ type: 'order:status_changed', payload: order });
    return { order } as T;
  }

  if (pathname === '/api/admin/orders/bulk-archive' && method === 'POST') {
    const restId = resolveRestId(db, session, url);
    const ids = Array.isArray(body.orderIds) ? (body.orderIds as string[]) : [];
    const archivedIds: string[] = [];
    const nowIso = new Date().toISOString();
    for (const id of ids) {
      const order = db.orders.find((o) => o.id === id && o.restaurantId === restId);
      if (order && !order.archived) {
        order.archived = true;
        order.archivedAt = nowIso;
        order.archivedBy = actorName;
        order.updatedAt = nowIso;
        archivedIds.push(id);
      }
    }
    saveDb(db);
    return { archivedIds } as T;
  }

  const ordDeleteMatch = pathname.match(/^\/api\/admin\/orders\/([^/]+)$/);
  if (ordDeleteMatch && method === 'DELETE') {
    const restId = resolveRestId(db, session, url);
    const order = db.orders.find((o) => o.id === ordDeleteMatch[1] && o.restaurantId === restId);
    if (!order) throw new Error('Order not found.');
    const nowIso = new Date().toISOString();
    order.archived = true;
    order.archivedAt = nowIso;
    order.archivedBy = actorName;
    order.updatedAt = nowIso;
    saveDb(db);
    return {
      action:
        order.status === OrderStatus.COMPLETED || order.paymentStatus === PaymentStatus.PAID
          ? 'archived'
          : 'soft_deleted',
      order,
    } as T;
  }

  const opsBillMatch = pathname.match(/^\/api\/ops\/tables\/([^/]+)\/request-bill$/);
  if (opsBillMatch && method === 'POST') {
    const table = db.tables.find((t) => t.id === opsBillMatch[1]);
    if (table) {
      table.status = TableStatus.BILL_REQUESTED;
      saveDb(db);
    }
    return { ok: true, table } as T;
  }

  // --- ADMIN OVERVIEW ---
  if (pathname === '/api/admin/overview' && method === 'GET') {
    const restId = resolveRestId(db, session, url);
    const rest = db.restaurants.find((r) => r.id === restId) || db.restaurants[0];
    return {
      restaurant: rest,
      restaurants: session?.user.role === UserRole.SUPER_ADMIN ? db.restaurants : [rest],
      analytics: computeAnalytics(db, rest.id),
      categories: db.categories.filter((c) => c.restaurantId === rest.id).sort((a, b) => a.sortOrder - b.sortOrder),
      items: db.menuItems.filter((i) => i.restaurantId === rest.id),
      tables: db.tables.filter((t) => t.restaurantId === rest.id).sort((a, b) => a.number - b.number),
      orders: db.orders.filter((o) => o.restaurantId === rest.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      payments: db.payments.filter((p) => p.restaurantId === rest.id),
      staff: db.staff.filter((s) => s.restaurantId === rest.id && s.role !== UserRole.SUPER_ADMIN),
      customers: db.customers.filter((c) => c.restaurantId === rest.id),
      feedback: db.feedback.filter((f) => f.restaurantId === rest.id),
      auditLogs: db.auditLogs.filter((a) => a.restaurantId === rest.id),
    } as T;
  }

  // --- ADMIN QR GENERATION ---
  const qrMatch = pathname.match(/^\/api\/admin\/tables\/([^/]+)\/qr$/);
  if (qrMatch && method === 'GET') {
    const restId = resolveRestId(db, session, url);
    const rest = db.restaurants.find((r) => r.id === restId) || db.restaurants[0];
    const table = db.tables.find((t) => t.id === qrMatch[1] && t.restaurantId === rest.id);
    if (!table) throw new Error('Table not found.');
    const targetUrl = `${window.location.origin}/?menu=${encodeURIComponent(rest.slug)}&table=${encodeURIComponent(table.qrToken)}`;
    const dataUrl = await QRCode.toDataURL(targetUrl, {
      width: 360,
      margin: 2,
      color: { dark: '#18181b', light: '#ffffff' },
    });
    return { url: targetUrl, dataUrl, table } as T;
  }

  // --- ADMIN CRUD ---
  if (pathname === '/api/admin/menu-items' && method === 'POST') {
    const restId = resolveRestId(db, session, url);
    const item: MenuItem = {
      id: randToken('item'),
      restaurantId: restId,
      categoryId: String(body.categoryId),
      name: String(body.name),
      description: String(body.description || ''),
      price: Number(body.price) || 100,
      isVeg: Boolean(body.isVeg),
      isBestseller: Boolean(body.isBestseller),
      available: body.available !== false,
      prepMinutes: Number(body.prepMinutes) || 15,
      station: (body.station as KitchenStation) || KitchenStation.MAIN,
      imageUrl: body.imageUrl ? String(body.imageUrl) : undefined,
    };
    db.menuItems.unshift(item);
    logAudit(db, restId, actorName, actorRole, 'Menu Item Added', `${item.name} (₹${item.price})`);
    saveDb(db);
    return { item } as T;
  }

  const itemMatch = pathname.match(/^\/api\/admin\/menu-items\/([^/]+)$/);
  if (itemMatch && method === 'PUT') {
    const item = db.menuItems.find((i) => i.id === itemMatch[1]);
    if (!item) throw new Error('Menu item not found.');
    Object.assign(item, {
      categoryId: String(body.categoryId ?? item.categoryId),
      name: String(body.name ?? item.name),
      description: String(body.description ?? item.description),
      price: Number(body.price ?? item.price),
      isVeg: Boolean(body.isVeg ?? item.isVeg),
      isBestseller: Boolean(body.isBestseller ?? item.isBestseller),
      available: Boolean(body.available ?? item.available),
      prepMinutes: Number(body.prepMinutes ?? item.prepMinutes),
      station: (body.station as KitchenStation) ?? item.station,
      imageUrl: body.imageUrl ? String(body.imageUrl) : item.imageUrl,
    });
    saveDb(db);
    return { item } as T;
  }
  if (itemMatch && method === 'DELETE') {
    db.menuItems = db.menuItems.filter((i) => i.id !== itemMatch[1]);
    saveDb(db);
    return { ok: true } as T;
  }

  if (pathname === '/api/admin/categories' && method === 'POST') {
    const restId = resolveRestId(db, session, url);
    const category: MenuCategory = {
      id: randToken('cat'),
      restaurantId: restId,
      name: String(body.name),
      sortOrder: Number(body.sortOrder) || 10,
      active: true,
    };
    db.categories.push(category);
    saveDb(db);
    return { category } as T;
  }

  const catMatch = pathname.match(/^\/api\/admin\/categories\/([^/]+)$/);
  if (catMatch && method === 'DELETE') {
    if (db.menuItems.some((i) => i.categoryId === catMatch[1])) {
      throw new Error('Move or remove items in this category before deleting it.');
    }
    db.categories = db.categories.filter((c) => c.id !== catMatch[1]);
    saveDb(db);
    return { ok: true } as T;
  }

  if (pathname === '/api/admin/tables' && method === 'POST') {
    const restId = resolveRestId(db, session, url);
    const table: DiningTable = {
      id: randToken('tbl'),
      restaurantId: restId,
      number: Number(body.number),
      label: String(body.label || `Table ${body.number}`),
      capacity: Number(body.capacity) || 4,
      qrToken: randToken('qr'),
      status: TableStatus.AVAILABLE,
    };
    db.tables.push(table);
    saveDb(db);
    return { table } as T;
  }

  const tblEditMatch = pathname.match(/^\/api\/admin\/tables\/([^/]+)$/);
  if (tblEditMatch && method === 'PATCH') {
    const restId = resolveRestId(db, session, url);
    const table = db.tables.find((t) => t.id === tblEditMatch[1] && t.restaurantId === restId);
    if (!table) throw new Error('Table not found.');
    if (body.number !== undefined) table.number = Number(body.number);
    if (body.label !== undefined) table.label = String(body.label);
    if (body.capacity !== undefined) table.capacity = Number(body.capacity);
    saveDb(db);
    return { table } as T;
  }
  if (tblEditMatch && method === 'DELETE') {
    const restId = resolveRestId(db, session, url);
    db.tables = db.tables.filter((t) => !(t.id === tblEditMatch[1] && t.restaurantId === restId));
    saveDb(db);
    return { ok: true } as T;
  }

  const rotateMatch = pathname.match(/^\/api\/admin\/tables\/([^/]+)\/rotate-qr$/);
  if (rotateMatch && method === 'POST') {
    const table = db.tables.find((t) => t.id === rotateMatch[1]);
    if (!table) throw new Error('Table not found.');
    table.qrToken = randToken('qr');
    saveDb(db);
    return { table } as T;
  }

  const resetTableMatch = pathname.match(/^\/api\/admin\/tables\/([^/]+)\/reset-session$/);
  if (resetTableMatch && method === 'POST') {
    const table = db.tables.find((t) => t.id === resetTableMatch[1]);
    if (!table) throw new Error('Table not found.');
    table.status = TableStatus.AVAILABLE;
    table.sessionId = undefined;
    saveDb(db);
    return { table } as T;
  }

  if (pathname === '/api/admin/payments/demo' && method === 'POST') {
    const restId = resolveRestId(db, session, url);
    let order = db.orders.find((o) => o.id === String(body.orderId) && o.restaurantId === restId);
    if (!order && body.orderSnapshot && typeof body.orderSnapshot === 'object') {
      const snap = body.orderSnapshot as Order;
      if (snap.id === String(body.orderId) && snap.restaurantId === restId) {
        order = { ...snap, history: Array.isArray(snap.history) ? [...snap.history] : [] };
        db.orders.unshift(order);
      }
    }
    if (!order) throw new Error('Order not found.');
    const methodName = (body.method as PaymentMethod) || PaymentMethod.UPI;
    const payment: Payment = {
      id: randToken('pay'),
      restaurantId: restId,
      orderId: order.id,
      orderNumber: order.orderNumber,
      tableNumber: order.tableNumber,
      method: methodName,
      amount: order.total,
      status: 'CAPTURED',
      idempotencyKey: String(body.idempotencyKey || randToken('idem')),
      reference: `DEMO-${methodName}-${Math.floor(10000 + Math.random() * 89999)}`,
      createdAt: new Date().toISOString(),
    };
    db.payments.unshift(payment);
    order.paymentStatus = PaymentStatus.PAID;
    order.updatedAt = new Date().toISOString();
    saveDb(db);
    return { payment, order, duplicate: false } as T;
  }

  if (pathname === '/api/admin/staff' && method === 'POST') {
    const restId = resolveRestId(db, session, url);
    const member: StaffMember = {
      id: randToken('staff'),
      restaurantId: restId,
      name: String(body.name),
      email: String(body.email).toLowerCase(),
      role: (body.role as UserRole) || UserRole.WAITER,
      active: true,
      assignedTableNumbers: Array.isArray(body.assignedTableNumbers)
        ? (body.assignedTableNumbers as number[])
        : [],
      createdAt: new Date().toISOString(),
    };
    db.staff.push(member);
    saveDb(db);
    return { staff: member } as T;
  }

  if (pathname === '/api/admin/settings' && method === 'PUT') {
    const restId = resolveRestId(db, session, url);
    const rest = db.restaurants.find((r) => r.id === restId);
    if (!rest) throw new Error('Restaurant not found.');
    Object.assign(rest, body);
    saveDb(db);
    return { restaurant: rest } as T;
  }

  if (pathname === '/api/admin/reset-demo' && method === 'POST') {
    const fresh = createInitialDemoDb();
    saveDb(fresh);
    return { ok: true } as T;
  }

  if (pathname === '/api/superadmin/restaurants' && method === 'POST') {
    const slug = String(body.slug || '').trim().toLowerCase();
    const rest: Restaurant = {
      id: randToken('rest'),
      slug,
      name: String(body.name),
      tagline: `Fresh kitchen ordering in ${String(body.location)}`,
      location: String(body.location),
      currency: 'INR',
      currencySymbol: '₹',
      taxRate: Number(body.taxRate) || 5,
      status: 'ACTIVE',
      plan: (body.plan as 'STARTER' | 'GROWTH' | 'ENTERPRISE') || 'GROWTH',
      phone: '+91 11 4000 0000',
      email: `admin@${slug}.demo`,
      address: String(body.location),
      openHours: '11:00 AM – 11:00 PM',
      allowGuestOrdering: true,
      demoMode: true,
      createdAt: new Date().toISOString(),
    };
    db.restaurants.push(rest);
    db.tables.push({
      id: randToken('tbl'),
      restaurantId: rest.id,
      number: 1,
      label: 'Table 1',
      capacity: 4,
      qrToken: randToken('qr'),
      status: TableStatus.AVAILABLE,
    });
    db.historicalSales[rest.id] = [];
    saveDb(db);
    return { restaurant: rest } as T;
  }

  const tenantStatusMatch = pathname.match(/^\/api\/superadmin\/restaurants\/([^/]+)\/status$/);
  if (tenantStatusMatch && method === 'PATCH') {
    const rest = db.restaurants.find((r) => r.id === tenantStatusMatch[1]);
    if (!rest) throw new Error('Restaurant not found.');
    rest.status = body.status === 'SUSPENDED' ? 'SUSPENDED' : 'ACTIVE';
    saveDb(db);
    return { restaurant: rest } as T;
  }

  throw new Error(`Endpoint not available in static demo mode: ${pathname}`);
}
