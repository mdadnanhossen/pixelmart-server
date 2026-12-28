import "dotenv/config";
import mongoose from "mongoose";

const run = async () => {
  const uri = process.env.DATABASE_URL;
  if (!uri) throw new Error("DATABASE_URL missing");
  await mongoose.connect(uri as string);

  const db = mongoose.connection.db;
  if (!db) throw new Error("No DB handle");

  const products = await db
    .collection("products")
    .find({}, { projection: { title: 1, thumbnail: 1, status: 1, sellerId: 1 } })
    .limit(50)
    .toArray();

  console.log(`TOTAL: ${products.length}`);
  for (const p of products) {
    console.log(`---`);
    console.log(`title: ${p.title}`);
    console.log(`status: ${p.status}`);
    console.log(`thumbnail: ${JSON.stringify(p.thumbnail)}`);
  }

  await mongoose.disconnect();
};

run().catch((err) => {
  console.error("DB_ERROR:", err instanceof Error ? err.message : err);
  process.exit(1);
});
