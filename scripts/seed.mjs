// Loads demo data for a small restaurant: categories, suppliers, ~30 items and
// two logins. It only runs on an empty database, so it's safe to run twice.
//
//   Locally:        npm run db:seed
//   In a container: node scripts/seed.mjs
//
// Optional env vars: SEED_MANAGER_PASSWORD, SEED_STAFF_PASSWORD
import bcrypt from "bcryptjs";
import postgres from "postgres";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL is not set.");
  process.exit(1);
}

const managerPassword = process.env.SEED_MANAGER_PASSWORD ?? "manager123";
const staffPassword = process.env.SEED_STAFF_PASSWORD ?? "staff123";

const sql = postgres(url, { max: 1, onnotice: () => {} });

const categories = [
  "Produce",
  "Proteins",
  "Dairy",
  "Dry Goods",
  "Beverages",
  "Cleaning & Paper",
];

const suppliers = [
  {
    name: "Green Valley Produce",
    contact: "Maria Lopez",
    phone: "555-0101",
    email: "orders@greenvalley.example",
  },
  {
    name: "Harbor Meats & Seafood",
    contact: "Tom Reyes",
    phone: "555-0102",
    email: "sales@harbormeats.example",
  },
  {
    name: "Sunrise Dairy Co.",
    contact: "Priya Shah",
    phone: "555-0103",
    email: "hello@sunrisedairy.example",
  },
  {
    name: "Metro Restaurant Supply",
    contact: "Dan Cole",
    phone: "555-0104",
    email: "orders@metrosupply.example",
  },
  {
    name: "Bean & Leaf Beverages",
    contact: "Aiko Tanaka",
    phone: "555-0105",
    email: "aiko@beanleaf.example",
  },
];

// [name, sku, category, supplier, unit, onHand, par, cost]
const items = [
  [
    "Roma Tomatoes",
    "PRD-001",
    "Produce",
    "Green Valley Produce",
    "kg",
    12,
    15,
    3.2,
  ],
  [
    "Yellow Onions",
    "PRD-002",
    "Produce",
    "Green Valley Produce",
    "kg",
    20,
    10,
    1.4,
  ],
  ["Garlic", "PRD-003", "Produce", "Green Valley Produce", "kg", 1.5, 2, 6.5],
  [
    "Romaine Lettuce",
    "PRD-004",
    "Produce",
    "Green Valley Produce",
    "case",
    2,
    4,
    28,
  ],
  [
    "Lemons",
    "PRD-005",
    "Produce",
    "Green Valley Produce",
    "each",
    60,
    40,
    0.35,
  ],
  [
    "Fresh Basil",
    "PRD-006",
    "Produce",
    "Green Valley Produce",
    "bunch",
    3,
    6,
    2.5,
  ],
  [
    "Russet Potatoes",
    "PRD-007",
    "Produce",
    "Green Valley Produce",
    "kg",
    25,
    20,
    1.1,
  ],
  [
    "Chicken Breast",
    "PRO-001",
    "Proteins",
    "Harbor Meats & Seafood",
    "kg",
    8,
    12,
    9.8,
  ],
  [
    "Ground Beef 80/20",
    "PRO-002",
    "Proteins",
    "Harbor Meats & Seafood",
    "kg",
    10,
    8,
    8.5,
  ],
  [
    "Atlantic Salmon",
    "PRO-003",
    "Proteins",
    "Harbor Meats & Seafood",
    "kg",
    2,
    5,
    22,
  ],
  ["Bacon", "PRO-004", "Proteins", "Harbor Meats & Seafood", "kg", 4, 4, 11.5],
  [
    "Large Eggs",
    "PRO-005",
    "Proteins",
    "Sunrise Dairy Co.",
    "dozen",
    18,
    12,
    3.9,
  ],
  ["Whole Milk", "DAI-001", "Dairy", "Sunrise Dairy Co.", "L", 10, 12, 1.25],
  ["Heavy Cream", "DAI-002", "Dairy", "Sunrise Dairy Co.", "L", 3, 6, 4.8],
  ["Unsalted Butter", "DAI-003", "Dairy", "Sunrise Dairy Co.", "kg", 5, 4, 9.2],
  ["Mozzarella", "DAI-004", "Dairy", "Sunrise Dairy Co.", "kg", 6, 8, 10.4],
  ["Parmesan", "DAI-005", "Dairy", "Sunrise Dairy Co.", "kg", 2.5, 2, 24],
  [
    "All-Purpose Flour",
    "DRY-001",
    "Dry Goods",
    "Metro Restaurant Supply",
    "kg",
    40,
    25,
    0.9,
  ],
  [
    "Spaghetti",
    "DRY-002",
    "Dry Goods",
    "Metro Restaurant Supply",
    "kg",
    9,
    10,
    2.1,
  ],
  [
    "Arborio Rice",
    "DRY-003",
    "Dry Goods",
    "Metro Restaurant Supply",
    "kg",
    6,
    5,
    3.6,
  ],
  [
    "Extra Virgin Olive Oil",
    "DRY-004",
    "Dry Goods",
    "Metro Restaurant Supply",
    "L",
    4,
    6,
    9.5,
  ],
  [
    "Canned San Marzano Tomatoes",
    "DRY-005",
    "Dry Goods",
    "Metro Restaurant Supply",
    "can",
    24,
    18,
    2.75,
  ],
  [
    "Kosher Salt",
    "DRY-006",
    "Dry Goods",
    "Metro Restaurant Supply",
    "kg",
    5,
    3,
    1.6,
  ],
  [
    "Black Peppercorns",
    "DRY-007",
    "Dry Goods",
    "Metro Restaurant Supply",
    "kg",
    0.4,
    1,
    18,
  ],
  [
    "Espresso Beans",
    "BEV-001",
    "Beverages",
    "Bean & Leaf Beverages",
    "kg",
    3,
    5,
    21,
  ],
  [
    "Black Tea",
    "BEV-002",
    "Beverages",
    "Bean & Leaf Beverages",
    "box",
    4,
    3,
    7.5,
  ],
  [
    "Sparkling Water",
    "BEV-003",
    "Beverages",
    "Bean & Leaf Beverages",
    "case",
    6,
    8,
    14,
  ],
  ["Orange Juice", "BEV-004", "Beverages", "Sunrise Dairy Co.", "L", 8, 6, 3.4],
  [
    "Dish Soap",
    "CLN-001",
    "Cleaning & Paper",
    "Metro Restaurant Supply",
    "L",
    2,
    4,
    6,
  ],
  [
    "Sanitizer Tablets",
    "CLN-002",
    "Cleaning & Paper",
    "Metro Restaurant Supply",
    "box",
    1,
    2,
    19,
  ],
  [
    "Paper Towels",
    "CLN-003",
    "Cleaning & Paper",
    "Metro Restaurant Supply",
    "case",
    3,
    3,
    32,
  ],
  [
    "To-Go Containers",
    "CLN-004",
    "Cleaning & Paper",
    "Metro Restaurant Supply",
    "case",
    5,
    4,
    41,
  ],
];

try {
  const [{ count }] = await sql`select count(*)::int as count from users`;
  if (count > 0) {
    console.log("Database already has users; skipping seed.");
  } else {
    await sql.begin(async (tx) => {
      const [manager] = await tx`
        insert into users (name, email, password_hash, role) values
          ('Morgan Manager', 'manager@simventory.local', ${await bcrypt.hash(managerPassword, 10)}, 'manager')
        returning id`;
      await tx`
        insert into users (name, email, password_hash, role) values
          ('Sam Staff', 'staff@simventory.local', ${await bcrypt.hash(staffPassword, 10)}, 'staff')`;

      const categoryIds = {};
      for (const name of categories) {
        const [row] =
          await tx`insert into categories (name) values (${name}) returning id`;
        categoryIds[name] = row.id;
      }

      const supplierIds = {};
      for (const s of suppliers) {
        const [row] = await tx`
          insert into suppliers (name, contact_name, phone, email)
          values (${s.name}, ${s.contact}, ${s.phone}, ${s.email})
          returning id`;
        supplierIds[s.name] = row.id;
      }

      for (const [
        name,
        sku,
        category,
        supplier,
        unit,
        onHand,
        par,
        cost,
      ] of items) {
        const [row] = await tx`
          insert into items (name, sku, category_id, supplier_id, unit, quantity_on_hand, par_level, cost_per_unit)
          values (${name}, ${sku}, ${categoryIds[category]}, ${supplierIds[supplier]}, ${unit}, ${onHand}, ${par}, ${cost})
          returning id`;
        await tx`
          insert into stock_movements (item_id, change, reason, user_id, note)
          values (${row.id}, ${onHand}, 'initial', ${manager.id}, 'Opening stock')`;
      }
    });

    console.log("Seed complete. Log in with:");
    console.log(`  manager@simventory.local / ${managerPassword}  (manager)`);
    console.log(`  staff@simventory.local   / ${staffPassword}  (staff)`);
  }
} catch (error) {
  console.error("Seed failed:", error);
  process.exitCode = 1;
} finally {
  await sql.end();
}
