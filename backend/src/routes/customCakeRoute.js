import express from "express";
import authMiddleware from "../middlewares/authMiddleware.js";
import {
  analyzeImage,
  estimatePrice,
  createCustomCakeRequest,
  getMyCustomCakeRequests,
  getCustomCakeDetail,
  cancelCustomCakeRequest,
} from "../controllers/customCakeController.js";

const router = express.Router();

// Tất cả route cần đăng nhập
router.use(authMiddleware);

// ── AI & Tính giá ───────────────────────────────────────────────────────────
router.post("/analyze", analyzeImage); // Step 1: gửi ảnh → AI JSON
router.post("/estimate", estimatePrice); // Step 2: tính giá + check kho

// ── CRUD ────────────────────────────────────────────────────────────────────
router.post("/", createCustomCakeRequest); // Tạo order PENDING
router.get("/", getMyCustomCakeRequests); // Danh sách của user
router.get("/:id", getCustomCakeDetail); // Chi tiết
router.put("/:id/cancel", cancelCustomCakeRequest); // User hủy

export default router;
