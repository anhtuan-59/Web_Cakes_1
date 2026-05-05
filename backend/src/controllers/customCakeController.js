/**
 * CUSTOM CAKE CONTROLLER
 * ─────────────────────────────────────────────────────────────────────────────
 * Flow:
 *  1. POST /api/custom-cakes/analyze   → AI phân tích ảnh → trả JSON (cake/topping/decor)
 *  2. POST /api/custom-cakes/estimate  → Tính giá + check kho nguyên liệu
 *  3. POST /api/custom-cakes           → Tạo order PENDING (chưa trừ kho)
 *  4. PUT  /api/custom-cakes/:id/cancel → User hủy (khi còn pending)
 *  5. GET  /api/custom-cakes           → Danh sách request của user
 *  6. GET  /api/custom-cakes/:id       → Chi tiết request
 *
 *  Admin confirm → trừ kho (transaction) → adminCustomCakeController.js
 */

import CustomCakeRequest from "../models/CustomCakeRequest.js";
import CustomCakeImage from "../models/CustomCakeImage.js";
import Ingredient from "../models/Ingredient.js";
import InventoryLog from "../models/InventoryLog.js";
import mongoose from "mongoose";

// ═══════════════════════════════════════════════════════════════════════════════
// CONSTANTS — Bảng giá & công thức nguyên liệu
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * 3 size chính theo yêu cầu:
 *  14-16cm → 300.000đ
 *  18-20cm → 350.000đ
 *  22-24cm → 400.000đ
 */
export const SIZES = {
  "14-16cm": { label: "14–16 cm", price: 300000, serves: "4–6 người" },
  "18-20cm": { label: "18–20 cm", price: 350000, serves: "8–12 người" },
  "22-24cm": { label: "22–24 cm", price: 400000, serves: "14–20 người" },
};

/**
 * 7 topping theo yêu cầu (10–20k mỗi cái tuỳ nguyên liệu):
 *  banana 10k | cherry 15k | chocolate 20k | kiwi 15k
 *  orange 10k | oreo 15k | strawberry 20k
 */
export const TOPPINGS = {
  banana: { label: "Chuối", price: 10000, ingredientName: "Chuối" },
  cherry: { label: "Cherry", price: 15000, ingredientName: "Cherry" },
  chocolate: { label: "Chocolate", price: 20000, ingredientName: "Socola" },
  kiwi: { label: "Kiwi", price: 15000, ingredientName: "Kiwi" },
  orange: { label: "Cam", price: 10000, ingredientName: "Cam" },
  oreo: { label: "Oreo", price: 15000, ingredientName: "Bánh Oreo" },
  strawberry: { label: "Dâu tây", price: 20000, ingredientName: "Dâu tây" },
};

/**
 * Decor:
 *  plain  → Bánh trơn (miễn phí)
 *  simple → Đơn giản  (+20.000đ)
 *  fancy  → Phức tạp  (+50.000đ)
 */
export const DECORS = {
  plain: { label: "Bánh trơn", price: 0 },
  simple: { label: "Đơn giản", price: 20000 },
  fancy: { label: "Phức tạp", price: 50000 },
};

/**
 * Công thức nguyên liệu theo size (tên phải khớp field `name` trong DB Ingredient)
 * Đây là công thức cơ bản cho phần bánh (không tính topping):
 *
 * Size 18-20cm (chuẩn): 5 trứng, 200g bột mì, 100g đường, 100g sữa, 50g dầu, 20g muối
 * Size 14-16cm: ~75% so với 18-20cm
 * Size 22-24cm: ~130% so với 18-20cm
 *
 * Đơn vị: gram (g) trừ "Trứng gà" = quả
 */
export const CAKE_RECIPE = {
  "14-16cm": {
    "Trứng gà": 4, // quả
    "Bột mì": 150, // g
    Đường: 75, // g
    "Sữa tươi": 75, // g/ml
    "Dầu ăn": 38, // g/ml
    Muối: 15, // g
    "Kem tươi": 150, // g (phủ bánh)
  },
  "18-20cm": {
    "Trứng gà": 5,
    "Bột mì": 200,
    Đường: 100,
    "Sữa tươi": 100,
    "Dầu ăn": 50,
    Muối: 20,
    "Kem tươi": 200,
  },
  "22-24cm": {
    "Trứng gà": 7,
    "Bột mì": 260,
    Đường: 130,
    "Sữa tươi": 130,
    "Dầu ăn": 65,
    Muối: 26,
    "Kem tươi": 260,
  },
};

/**
 * Nguyên liệu cần cho mỗi topping (mỗi phần trang trí trên 1 bánh)
 * Đơn vị: gram (g) hoặc quả/cái
 */
const TOPPING_RECIPE = {
  banana: { Chuối: 100 }, // g
  cherry: { Cherry: 50 }, // g
  chocolate: { Socola: 100 }, // g
  kiwi: { Kiwi: 80 }, // g
  orange: { Cam: 80 }, // g
  oreo: { "Bánh Oreo": 60 }, // g (~5 cái)
  strawberry: { "Dâu tây": 80 }, // g
};

// ═══════════════════════════════════════════════════════════════════════════════
// HELPERS
// ═══════════════════════════════════════════════════════════════════════════════

/** Tính tổng giá theo size + toppings[] + decor */
function calcPrice({ size, toppings = [], decor }) {
  const basePrice = SIZES[size]?.price ?? SIZES["18-20cm"].price;
  const decorPrice = DECORS[decor]?.price ?? 0;
  const topPrice = toppings.reduce(
    (sum, t) => sum + (TOPPINGS[t]?.price ?? 0),
    0,
  );
  return basePrice + decorPrice + topPrice;
}

/** Tổng hợp nguyên liệu cần từ recipe bánh + toppings */
function buildRequiredIngredients(size, toppings = []) {
  const required = {};

  // Nguyên liệu bánh cơ bản
  const recipe = CAKE_RECIPE[size] ?? CAKE_RECIPE["18-20cm"];
  for (const [name, qty] of Object.entries(recipe)) {
    required[name] = (required[name] ?? 0) + qty;
  }

  // Nguyên liệu topping
  for (const topKey of toppings) {
    const topRecipe = TOPPING_RECIPE[topKey];
    if (!topRecipe) continue;
    for (const [name, qty] of Object.entries(topRecipe)) {
      required[name] = (required[name] ?? 0) + qty;
    }
  }

  return required; // { "Trứng gà": 5, "Bột mì": 200, ... }
}

/**
 * Kiểm tra kho nguyên liệu
 * @returns { feasible, missing[], sufficient[], required{} }
 */
async function checkIngredients(size, toppings = []) {
  const required = buildRequiredIngredients(size, toppings);
  const names = Object.keys(required);
  const ingredients = await Ingredient.find({
    name: { $in: names },
    isDeleted: false,
  });

  const missing = [];
  const sufficient = [];

  for (const [name, needed] of Object.entries(required)) {
    const ing = ingredients.find((i) => i.name === name);
    if (!ing) {
      // Không tìm thấy nguyên liệu trong DB → coi như thiếu
      missing.push({ name, needed, current: 0, unit: "g" });
    } else if (ing.stock < needed) {
      missing.push({ name, needed, current: ing.stock, unit: ing.unit });
    } else {
      sufficient.push({ name, needed, current: ing.stock, unit: ing.unit });
    }
  }

  return { feasible: missing.length === 0, missing, sufficient, required };
}

/**
 * Trừ kho nguyên liệu — gọi trong transaction khi admin confirm
 */
export async function deductIngredients(
  size,
  toppings = [],
  session,
  orderId = "",
) {
  const required = buildRequiredIngredients(size, toppings);
  const names = Object.keys(required);
  const ingredients = await Ingredient.find({
    name: { $in: names },
    isDeleted: false,
  }).session(session);

  for (const [name, needed] of Object.entries(required)) {
    const ing = ingredients.find((i) => i.name === name);
    if (!ing) continue; // đã check trước — nếu thiếu thì admin không confirm được

    const stockBefore = ing.stock;
    ing.stock = Math.max(0, ing.stock - needed);
    await ing.save({ session });

    await InventoryLog.create(
      [
        {
          ingredient: ing._id,
          ingredientName: ing.name,
          ingredientUnit: ing.unit,
          type: "export",
          quantity: needed,
          stockBefore,
          stockAfter: ing.stock,
          note: `Xuất kho cho đơn bánh custom${orderId ? ` #${orderId}` : ""}`,
        },
      ],
      { session },
    );
  }
}

// ═══════════════════════════════════════════════════════════════════════════════
// POST /api/custom-cakes/analyze
// ─────────────────────────────────────────────────────────────────────────────
// Nhận ảnh từ FE (base64), gọi AI phân tích, trả JSON gợi ý.
//
// ┌─────────────────────────────────────────────────────────────────────────┐
// │  ⚙️  TÍCH HỢP AI THẬT — BẬT KHI CÓ API KEY                           │
// │                                                                         │
// │  1. Cài package:  npm install @anthropic-ai/sdk                         │
// │  2. Thêm vào .env:  ANTHROPIC_API_KEY=sk-ant-...                        │
// │  3. Thay khối MOCK bên dưới bằng đoạn code sau:                         │
// │                                                                         │
// │  ─── PASTE VÀO ĐÂY ───────────────────────────────────────────────── │
// │  import Anthropic from "@anthropic-ai/sdk";                            │
// │  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY});│
// │                                                                         │
// │  const { imageBase64 } = req.body;                                      │
// │  const base64Data = imageBase64.replace(/^data:image\/\w+;base64,/, "");│
// │  const mediaType  = imageBase64.match(/data:(image\/\w+);/)?.[1]        │
// │                  || "image/jpeg";                                        │
// │                                                                         │
// │  const response = await client.messages.create({                        │
// │    model: "claude-opus-4-5",                                            │
// │    max_tokens: 1024,                                                     │
// │    messages: [{                                                          │
// │      role: "user",                                                       │
// │      content: [                                                          │
// │        { type: "image",                                                  │
// │          source: { type: "base64", media_type: mediaType, data: base64Data } },│
// │        { type: "text", text: `Phân tích chiếc bánh kem trong ảnh và trả│
// │  về JSON (không có text thừa) với cấu trúc sau:                         │
// │  {                                                                       │
// │    "cake":    "mô tả lớp bánh",                                         │
// │    "toppings": ["banana"|"cherry"|"chocolate"|"kiwi"|"orange"|"oreo"|"strawberry"],│
// │    "decor":   "plain"|"simple"|"fancy",                                 │
// │    "description": "mô tả tổng thể ngắn gọn",                           │
// │    "confidence": 0.0–1.0                                                │
// │  }` }                                                                   │
// │      ]                                                                   │
// │    }]                                                                    │
// │  });                                                                     │
// │                                                                         │
// │  const aiJson = JSON.parse(response.content[0].text);                   │
// │  return res.json({ ai_analysis: aiJson });                               │
// └─────────────────────────────────────────────────────────────────────────┘
//
// ═══════════════════════════════════════════════════════════════════════════════
export const analyzeImage = async (req, res) => {
  try {
    // ── MOCK DATA — xoá khối này khi bật AI thật ──────────────────────────
    const mockResult = {
      ai_analysis: {
        cake: "Bánh kem tươi phủ kem trắng nhiều tầng",
        toppings: ["strawberry", "kiwi"], // chỉ dùng key trong TOPPINGS
        decor: "simple", // plain | simple | fancy
        description:
          "Bánh kem tươi phủ trắng, trang trí dâu tây & kiwi, viền đơn giản",
        confidence: 0.85,
      },
    };
    return res.json(mockResult);
    // ── HẾT MOCK ────────────────────────────────────────────────────────────
  } catch (error) {
    console.error("analyzeImage error:", error);
    res.status(500).json({ message: "Lỗi phân tích ảnh" });
  }
};

// ═══════════════════════════════════════════════════════════════════════════════
// POST /api/custom-cakes/estimate
// Body: { size, toppings[], decor }
// Trả về: { estimatedPrice, breakdown, inventory }
// ═══════════════════════════════════════════════════════════════════════════════
export const estimatePrice = async (req, res) => {
  try {
    const { size, toppings = [], decor = "plain" } = req.body;

    if (!size || !SIZES[size]) {
      return res.status(400).json({ message: "Kích thước bánh không hợp lệ" });
    }

    const estimatedPrice = calcPrice({ size, toppings, decor });

    const breakdown = {
      base: SIZES[size].price,
      decor: DECORS[decor]?.price ?? 0,
      toppings: toppings.map((t) => ({
        key: t,
        label: TOPPINGS[t]?.label ?? t,
        price: TOPPINGS[t]?.price ?? 0,
      })),
      total: estimatedPrice,
    };

    const { feasible, missing, sufficient } = await checkIngredients(
      size,
      toppings,
    );

    res.json({
      estimatedPrice,
      breakdown,
      inventory: { feasible, missing, sufficient },
    });
  } catch (error) {
    console.error("estimatePrice error:", error);
    res.status(500).json({ message: "Lỗi tính giá" });
  }
};

// ═══════════════════════════════════════════════════════════════════════════════
// POST /api/custom-cakes
// Tạo order PENDING — chưa trừ kho (admin confirm mới trừ)
// Body: { size, toppings[], decor, note, deliveryDate, aiAnalysis{} }
// ═══════════════════════════════════════════════════════════════════════════════
export const createCustomCakeRequest = async (req, res) => {
  try {
    const {
      size,
      toppings = [],
      decor = "plain",
      note,
      deliveryDate,
      aiAnalysis, // JSON từ bước analyze: { cake, toppings, decor, description }
    } = req.body;

    if (!size || !SIZES[size]) {
      return res.status(400).json({ message: "Kích thước bánh không hợp lệ" });
    }

    // Tính giá & check kho (chỉ để lưu thông tin, chưa trừ)
    const estimatedPrice = calcPrice({ size, toppings, decor });
    const { feasible, missing } = await checkIngredients(size, toppings);

    // Tạo mô tả tổng hợp
    const toppingLabels = toppings
      .map((t) => TOPPINGS[t]?.label ?? t)
      .join(", ");
    const description =
      aiAnalysis?.description ||
      [
        `Size ${SIZES[size].label}`,
        toppingLabels && `Topping: ${toppingLabels}`,
        `Decor: ${DECORS[decor]?.label}`,
      ]
        .filter(Boolean)
        .join(" | ");

    const request = await CustomCakeRequest.create({
      user: req.user._id,
      size,
      toppings, // lưu array key
      decor,
      note,
      deliveryDate: deliveryDate || undefined,
      description,
      aiRawJson: aiAnalysis ?? null,
      estimatedPrice,
      inventoryFeasible: feasible,
      inventoryMissing: feasible ? [] : missing.map((m) => m.name),
      status: "pending",
    });

    res.status(201).json({
      message: "Đã gửi yêu cầu bánh custom thành công",
      requestId: request._id,
      estimatedPrice,
      inventoryFeasible: feasible,
      inventoryMissing: feasible ? [] : missing,
    });
  } catch (error) {
    console.error("createCustomCakeRequest error:", error);
    res.status(500).json({ message: "Lỗi hệ thống" });
  }
};

// ═══════════════════════════════════════════════════════════════════════════════
// GET /api/custom-cakes — Danh sách request của user
// ═══════════════════════════════════════════════════════════════════════════════
export const getMyCustomCakeRequests = async (req, res) => {
  try {
    const requests = await CustomCakeRequest.find({ user: req.user._id }).sort({
      createdAt: -1,
    });
    res.json(requests);
  } catch (error) {
    console.error("getMyCustomCakeRequests error:", error);
    res.status(500).json({ message: "Lỗi hệ thống" });
  }
};

// ═══════════════════════════════════════════════════════════════════════════════
// GET /api/custom-cakes/:id — Chi tiết request
// ═══════════════════════════════════════════════════════════════════════════════
export const getCustomCakeDetail = async (req, res) => {
  try {
    const request = await CustomCakeRequest.findOne({
      _id: req.params.id,
      user: req.user._id,
    });
    if (!request)
      return res.status(404).json({ message: "Yêu cầu không tồn tại" });

    const images = await CustomCakeImage.find({ customRequest: request._id });
    res.json({ request, images });
  } catch (error) {
    console.error("getCustomCakeDetail error:", error);
    res.status(500).json({ message: "Lỗi hệ thống" });
  }
};

// ═══════════════════════════════════════════════════════════════════════════════
// PUT /api/custom-cakes/:id/cancel — User hủy khi còn pending
// ═══════════════════════════════════════════════════════════════════════════════
export const cancelCustomCakeRequest = async (req, res) => {
  try {
    const request = await CustomCakeRequest.findOne({
      _id: req.params.id,
      user: req.user._id,
      status: "pending",
    });
    if (!request)
      return res.status(400).json({ message: "Không thể hủy yêu cầu này" });

    request.status = "cancelled";
    await request.save();

    res.json({ message: "Đã hủy yêu cầu bánh custom" });
  } catch (error) {
    console.error("cancelCustomCakeRequest error:", error);
    res.status(500).json({ message: "Lỗi hệ thống" });
  }
};
