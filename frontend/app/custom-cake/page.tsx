"use client";
/**
 * /custom-cake — Trang đặt bánh custom có AI
 *
 * Flow 4 bước:
 *  1. Upload ảnh → AI phân tích
 *  2. Chọn size + topping thêm + decor (AI gợi ý sẵn, user sửa được)
 *  3. Xem giá + trạng thái kho nguyên liệu
 *  4. Xác nhận → tạo order PENDING
 */

import { useState, useRef } from "react";
import Image from "next/image";

// ─── Kiểu dữ liệu ────────────────────────────────────────────────────────────

interface AiAnalysis {
  cake: string;
  toppings: string[]; // key: banana | cherry | chocolate | kiwi | orange | oreo | strawberry
  decor: string; // plain | simple | fancy
  description: string;
  confidence: number;
}

interface InventoryItem {
  name: string;
  needed: number;
  current: number;
  unit: string;
}

interface EstimateResult {
  estimatedPrice: number;
  breakdown: {
    base: number;
    decor: number;
    toppings: { key: string; label: string; price: number }[];
    total: number;
  };
  inventory: {
    feasible: boolean;
    missing: InventoryItem[];
    sufficient: InventoryItem[];
  };
}

// ─── Hằng số (đồng bộ với BE) ────────────────────────────────────────────────

const SIZES = [
  { value: "14-16cm", label: "14–16 cm", price: 300000, serves: "4–6 người" },
  { value: "18-20cm", label: "18–20 cm", price: 350000, serves: "8–12 người" },
  { value: "22-24cm", label: "22–24 cm", price: 400000, serves: "14–20 người" },
];

const TOPPINGS = [
  { value: "banana", label: "Chuối", emoji: "🍌", price: 10000 },
  { value: "cherry", label: "Cherry", emoji: "🍒", price: 15000 },
  { value: "chocolate", label: "Chocolate", emoji: "🍫", price: 20000 },
  { value: "kiwi", label: "Kiwi", emoji: "🥝", price: 15000 },
  { value: "orange", label: "Cam", emoji: "🍊", price: 10000 },
  { value: "oreo", label: "Oreo", emoji: "🍪", price: 15000 },
  { value: "strawberry", label: "Dâu tây", emoji: "🍓", price: 20000 },
];

const DECORS = [
  {
    value: "plain",
    label: "Bánh trơn",
    desc: "Phủ kem trơn, không trang trí",
    price: 0,
  },
  {
    value: "simple",
    label: "Đơn giản",
    desc: "Viền kem, hoa nhỏ đơn giản",
    price: 20000,
  },
  {
    value: "fancy",
    label: "Phức tạp",
    desc: "Trang trí tinh xảo, nghệ thuật",
    price: 50000,
  },
];

// Bước hiển thị
type Step = "upload" | "customize" | "estimate" | "done";
const STEP_LABELS = ["Upload ảnh", "Tuỳ chỉnh", "Xem giá", "Xác nhận"];

// ─── Helpers ────────────────────────────────────────────────────────────────

const fmt = (n: number) =>
  n.toLocaleString("vi-VN", { style: "currency", currency: "VND" });

const BASE_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:5001/api";
const getToken = () =>
  typeof window !== "undefined" ? localStorage.getItem("accessToken") : null;

async function apiFetch<T>(path: string, opts: RequestInit = {}): Promise<T> {
  const token = getToken();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(opts.headers as Record<string, string>),
  };
  if (token) headers["Authorization"] = `Bearer ${token}`;
  const res = await fetch(`${BASE_URL}${path}`, {
    ...opts,
    headers,
    credentials: "include",
  });
  if (!res.ok) {
    const err = await res
      .json()
      .catch(() => ({ message: `HTTP ${res.status}` }));
    throw new Error(err.message || `HTTP ${res.status}`);
  }
  return res.json();
}

// ═══════════════════════════════════════════════════════════════════════════════
// COMPONENT
// ═══════════════════════════════════════════════════════════════════════════════

export default function CustomCakePage() {
  // Bước hiện tại
  const [step, setStep] = useState<Step>("upload");
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState<{
    msg: string;
    type: "ok" | "err";
  } | null>(null);

  // Ảnh
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  // Kết quả AI
  const [aiResult, setAiResult] = useState<AiAnalysis | null>(null);

  // Lựa chọn của user (được pre-fill từ AI)
  const [size, setSize] = useState("18-20cm");
  const [toppings, setToppings] = useState<string[]>([]);
  const [decor, setDecor] = useState("plain");
  const [note, setNote] = useState("");
  const [deliveryDate, setDeliveryDate] = useState("");

  // Kết quả estimate
  const [estimate, setEstimate] = useState<EstimateResult | null>(null);

  // Order đã tạo
  const [orderId, setOrderId] = useState<string | null>(null);

  // ── Toast ────────────────────────────────────────────────────────────────

  const showToast = (msg: string, type: "ok" | "err" = "ok") => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 4500);
  };

  // ── Xử lý file ảnh ───────────────────────────────────────────────────────

  const handleFile = (file: File) => {
    if (!file.type.startsWith("image/")) {
      showToast("Chỉ chấp nhận file ảnh", "err");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      showToast("Ảnh vượt quá 10MB", "err");
      return;
    }
    if (imagePreview) URL.revokeObjectURL(imagePreview);
    setImageFile(file);
    setImagePreview(URL.createObjectURL(file));
    setAiResult(null);
    setEstimate(null);
  };

  // ── Step 1 → Step 2: AI analyze ──────────────────────────────────────────

  const handleAnalyze = async () => {
    if (!imageFile) {
      showToast("Vui lòng chọn ảnh mẫu bánh", "err");
      return;
    }
    setLoading(true);
    try {
      // Chuyển ảnh sang base64
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(reader.result as string);
        reader.onerror = reject;
        reader.readAsDataURL(imageFile);
      });

      const data = await apiFetch<{ ai_analysis: AiAnalysis }>(
        "/custom-cakes/analyze",
        {
          method: "POST",
          body: JSON.stringify({ imageBase64: base64 }),
        },
      );

      const ai = data.ai_analysis;
      setAiResult(ai);

      // Pre-fill form theo gợi ý AI
      if (ai.toppings?.length)
        setToppings(
          ai.toppings.filter((t) => TOPPINGS.some((opt) => opt.value === t)),
        );
      if (ai.decor && ["plain", "simple", "fancy"].includes(ai.decor))
        setDecor(ai.decor);

      setStep("customize");
      showToast("AI đã phân tích xong! Bạn có thể chỉnh sửa bên dưới ✨");
    } catch (e: any) {
      showToast(e.message || "Lỗi phân tích ảnh", "err");
    } finally {
      setLoading(false);
    }
  };

  // ── Step 2 → Step 3: Tính giá & check kho ────────────────────────────────

  const handleEstimate = async () => {
    setLoading(true);
    try {
      const data = await apiFetch<EstimateResult>("/custom-cakes/estimate", {
        method: "POST",
        body: JSON.stringify({ size, toppings, decor }),
      });
      setEstimate(data);
      setStep("estimate");
    } catch (e: any) {
      showToast(e.message || "Lỗi tính giá", "err");
    } finally {
      setLoading(false);
    }
  };

  // ── Step 3 → Done: Tạo order ─────────────────────────────────────────────

  const handleConfirm = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{
        message: string;
        requestId: string;
        estimatedPrice: number;
        inventoryFeasible: boolean;
        inventoryMissing: any[];
      }>("/custom-cakes", {
        method: "POST",
        body: JSON.stringify({
          size,
          toppings,
          decor,
          note,
          deliveryDate: deliveryDate || undefined,
          aiAnalysis: aiResult,
        }),
      });
      setOrderId(res.requestId);
      setStep("done");
      showToast(
        res.inventoryFeasible
          ? "Đặt bánh thành công! 🎂"
          : "Đơn đã gửi — kho nguyên liệu đang thiếu, admin sẽ xác nhận",
      );
    } catch (e: any) {
      showToast(e.message || "Lỗi tạo đơn", "err");
    } finally {
      setLoading(false);
    }
  };

  // ── Helpers UI ────────────────────────────────────────────────────────────

  const toggleTopping = (val: string) =>
    setToppings((prev) =>
      prev.includes(val) ? prev.filter((t) => t !== val) : [...prev, val],
    );

  const stepIndex = (
    ["upload", "customize", "estimate", "done"] as Step[]
  ).indexOf(step);

  const resetAll = () => {
    setStep("upload");
    setImageFile(null);
    setImagePreview(null);
    setAiResult(null);
    setEstimate(null);
    setOrderId(null);
    setSize("18-20cm");
    setToppings([]);
    setDecor("plain");
    setNote("");
    setDeliveryDate("");
  };

  // ══════════════════════════════════════════════════════════════════════════════
  // RENDER
  // ══════════════════════════════════════════════════════════════════════════════

  return (
    <div className="min-h-screen bg-[#FDF6F0]">
      {/* ── Hero banner ───────────────────────────────────────────────────── */}
      <section className="relative w-full h-[260px]">
        <Image
          src="/cakebg.png"
          alt="Custom Cake"
          fill
          className="object-cover"
          priority
        />
        <div className="absolute inset-0 bg-gradient-to-b from-black/55 to-black/20" />
        <div className="absolute inset-0 flex flex-col justify-center items-center text-center text-white px-6">
          <p className="text-xs tracking-[0.3em] mb-2 uppercase opacity-75">
            Witchy Bakery
          </p>
          <h1 className="text-4xl font-bold drop-shadow-lg">Đặt Bánh Custom</h1>
          <p className="mt-2 text-sm opacity-70">
            Upload ảnh → AI gợi ý → Chọn size & topping → Đặt ngay
          </p>
        </div>
      </section>

      {/* ── Step bar ──────────────────────────────────────────────────────── */}
      {step !== "done" && (
        <div className="max-w-xl mx-auto px-4 pt-7 pb-1">
          <div className="relative flex items-start justify-between">
            {/* Đường kết nối */}
            <div className="absolute top-4 left-0 right-0 h-0.5 bg-gray-200" />
            <div
              className="absolute top-4 left-0 h-0.5 bg-pink-500 transition-all duration-500"
              style={{ width: `${(stepIndex / 2) * 100}%` }}
            />
            {STEP_LABELS.slice(0, 3).map((label, i) => (
              <div key={i} className="flex flex-col items-center relative z-10">
                <div
                  className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold border-2 transition-all
                  ${
                    i < stepIndex
                      ? "bg-pink-500 border-pink-500 text-white"
                      : i === stepIndex
                        ? "bg-white border-pink-500 text-pink-600 ring-4 ring-pink-100"
                        : "bg-white border-gray-200 text-gray-400"
                  }`}
                >
                  {i < stepIndex ? "✓" : i + 1}
                </div>
                <span
                  className={`mt-1.5 text-xs font-medium whitespace-nowrap ${i <= stepIndex ? "text-pink-600" : "text-gray-400"}`}
                >
                  {label}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="max-w-xl mx-auto px-4 py-7 space-y-5">
        {/* ╔══════════════════════════════════════════════════════════════════╗
            ║  BƯỚC 1 — UPLOAD ẢNH                                            ║
            ╚══════════════════════════════════════════════════════════════════╝ */}
        {step === "upload" && (
          <div className="space-y-4">
            {/* Vùng kéo thả */}
            <div
              onClick={() => !loading && fileRef.current?.click()}
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                if (e.dataTransfer.files[0])
                  handleFile(e.dataTransfer.files[0]);
              }}
              className={`border-2 border-dashed rounded-2xl p-8 text-center cursor-pointer transition-all select-none
                ${dragOver ? "border-pink-500 bg-pink-50 scale-[1.01]" : "border-gray-300 hover:border-pink-400 hover:bg-pink-50/40"}
                ${loading ? "opacity-50 pointer-events-none" : ""}`}
            >
              <input
                type="file"
                accept="image/*"
                ref={fileRef}
                className="hidden"
                onChange={(e) => {
                  if (e.target.files?.[0]) handleFile(e.target.files[0]);
                  e.target.value = "";
                }}
              />
              {imagePreview ? (
                <>
                  <img
                    src={imagePreview}
                    alt="preview"
                    className="max-h-64 w-full object-contain rounded-xl mx-auto"
                  />
                  <p className="mt-3 text-sm text-gray-400">
                    Nhấn để đổi ảnh khác
                  </p>
                </>
              ) : (
                <>
                  <div className="text-5xl mb-3">📸</div>
                  <p className="font-semibold text-gray-700">
                    Tải ảnh mẫu bánh lên
                  </p>
                  <p className="text-sm text-gray-400 mt-1">
                    Kéo thả hoặc nhấn để chọn • Tối đa 10MB
                  </p>
                </>
              )}
            </div>

            {imagePreview && (
              <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 text-sm text-amber-800">
                💡 AI sẽ nhận diện loại bánh, topping và decor từ ảnh để gợi ý
                sẵn cho bạn.
              </div>
            )}

            <button
              onClick={handleAnalyze}
              disabled={!imageFile || loading}
              className={`w-full py-4 rounded-2xl font-bold text-base transition shadow-md
                ${
                  !imageFile || loading
                    ? "bg-gray-200 text-gray-400 cursor-not-allowed"
                    : "bg-pink-600 text-white hover:bg-pink-700 active:scale-[0.98]"
                }`}
            >
              {loading ? (
                <span className="flex items-center justify-center gap-2">
                  <svg
                    className="animate-spin w-5 h-5"
                    fill="none"
                    viewBox="0 0 24 24"
                  >
                    <circle
                      className="opacity-25"
                      cx="12"
                      cy="12"
                      r="10"
                      stroke="currentColor"
                      strokeWidth="4"
                    />
                    <path
                      className="opacity-75"
                      fill="currentColor"
                      d="M4 12a8 8 0 018-8v8z"
                    />
                  </svg>
                  AI đang phân tích ảnh...
                </span>
              ) : (
                "✨ Phân tích ảnh bằng AI"
              )}
            </button>

            <button
              onClick={() => setStep("customize")}
              disabled={loading}
              className="w-full py-3 rounded-2xl border border-gray-200 text-sm font-medium text-gray-500 hover:bg-gray-50 transition"
            >
              Bỏ qua, tự chọn →
            </button>
          </div>
        )}

        {/* ╔══════════════════════════════════════════════════════════════════╗
            ║  BƯỚC 2 — CHỈNH SỬA / TUỲ CHỈNH                               ║
            ╚══════════════════════════════════════════════════════════════════╝ */}
        {step === "customize" && (
          <div className="space-y-5">
            {/* Banner kết quả AI */}
            {aiResult && (
              <div className="bg-gradient-to-r from-violet-50 to-pink-50 border border-violet-200 rounded-2xl p-4">
                <div className="flex gap-3 items-start">
                  <span className="text-2xl">🤖</span>
                  <div className="flex-1">
                    <p className="font-semibold text-violet-800 text-sm">
                      AI đã phân tích ảnh của bạn
                    </p>
                    <p className="text-sm text-violet-600 mt-0.5">
                      {aiResult.description}
                    </p>
                    <div className="mt-2 flex items-center gap-2">
                      <span className="text-xs text-violet-400">
                        Độ chắc chắn
                      </span>
                      <div className="flex-1 bg-violet-200 rounded-full h-1.5 overflow-hidden">
                        <div
                          className="bg-violet-500 h-1.5 rounded-full"
                          style={{
                            width: `${(aiResult.confidence * 100).toFixed(0)}%`,
                          }}
                        />
                      </div>
                      <span className="text-xs font-semibold text-violet-600">
                        {(aiResult.confidence * 100).toFixed(0)}%
                      </span>
                    </div>
                    <p className="text-xs text-violet-400 mt-1.5">
                      Gợi ý đã được điền sẵn. Bạn có thể chỉnh sửa bên dưới.
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* ── Chọn size ── */}
            <div className="bg-white rounded-2xl p-5 shadow-sm">
              <h3 className="font-bold text-gray-800 mb-3 flex items-center gap-2">
                🎂 <span>Kích thước bánh</span>
              </h3>
              <div className="grid grid-cols-3 gap-3">
                {SIZES.map((s) => (
                  <button
                    key={s.value}
                    onClick={() => setSize(s.value)}
                    className={`py-4 px-2 rounded-xl border-2 text-center transition-all
                      ${
                        size === s.value
                          ? "border-pink-500 bg-pink-50 text-pink-700"
                          : "border-gray-200 hover:border-pink-300 text-gray-700"
                      }`}
                  >
                    <div className="font-bold text-base">{s.label}</div>
                    <div className="text-xs text-gray-500 mt-0.5">
                      {s.serves}
                    </div>
                    <div
                      className={`text-sm font-semibold mt-1.5 ${size === s.value ? "text-pink-600" : "text-gray-600"}`}
                    >
                      {fmt(s.price)}
                    </div>
                  </button>
                ))}
              </div>
            </div>

            {/* ── Topping thêm ── */}
            <div className="bg-white rounded-2xl p-5 shadow-sm">
              <h3 className="font-bold text-gray-800 mb-1 flex items-center gap-2">
                🍓 <span>Topping thêm</span>
              </h3>
              <p className="text-xs text-gray-400 mb-3">
                Chọn nhiều topping — tính thêm theo từng loại
              </p>
              <div className="grid grid-cols-2 gap-2">
                {TOPPINGS.map((t) => {
                  const sel = toppings.includes(t.value);
                  const aiSuggested = aiResult?.toppings?.includes(t.value);
                  return (
                    <button
                      key={t.value}
                      onClick={() => toggleTopping(t.value)}
                      className={`flex items-center gap-3 px-4 py-3 rounded-xl border-2 text-left transition-all relative
                        ${sel ? "border-pink-500 bg-pink-50" : "border-gray-200 hover:border-pink-300"}`}
                    >
                      {aiSuggested && !sel && (
                        <span className="absolute -top-1.5 -right-1.5 text-[10px] bg-violet-500 text-white px-1.5 py-0.5 rounded-full font-bold">
                          AI
                        </span>
                      )}
                      <span className="text-xl">{t.emoji}</span>
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-medium text-gray-800">
                          {t.label}
                        </div>
                        <div className="text-xs text-gray-400">
                          +{fmt(t.price)}
                        </div>
                      </div>
                      <div
                        className={`w-5 h-5 rounded-full border-2 flex items-center justify-center flex-shrink-0 transition-all
                        ${sel ? "bg-pink-500 border-pink-500" : "border-gray-300"}`}
                      >
                        {sel && (
                          <svg
                            viewBox="0 0 10 8"
                            className="w-3 h-3 fill-white"
                          >
                            <path d="M1 4l3 3 5-6" />
                          </svg>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* ── Decor ── */}
            <div className="bg-white rounded-2xl p-5 shadow-sm">
              <h3 className="font-bold text-gray-800 mb-3 flex items-center gap-2">
                🎀 <span>Trang trí bánh</span>
              </h3>
              <div className="space-y-2">
                {DECORS.map((d) => (
                  <button
                    key={d.value}
                    onClick={() => setDecor(d.value)}
                    className={`w-full flex items-center justify-between px-4 py-3.5 rounded-xl border-2 text-left transition-all
                      ${decor === d.value ? "border-pink-500 bg-pink-50" : "border-gray-200 hover:border-pink-300"}`}
                  >
                    <div>
                      <span className="font-semibold text-sm text-gray-800">
                        {d.label}
                      </span>
                      <span className="text-xs text-gray-400 ml-2">
                        — {d.desc}
                      </span>
                    </div>
                    <span
                      className={`text-sm font-bold ${decor === d.value ? "text-pink-600" : "text-gray-500"}`}
                    >
                      {d.price === 0 ? "Miễn phí" : `+${fmt(d.price)}`}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            {/* ── Thông tin thêm ── */}
            <div className="bg-white rounded-2xl p-5 shadow-sm space-y-4">
              <h3 className="font-bold text-gray-800">📝 Thông tin thêm</h3>
              <div>
                <label className="text-sm font-medium text-gray-700">
                  Ngày nhận bánh
                </label>
                <input
                  type="date"
                  value={deliveryDate}
                  min={
                    new Date(Date.now() + 2 * 86400000)
                      .toISOString()
                      .split("T")[0]
                  }
                  onChange={(e) => setDeliveryDate(e.target.value)}
                  className="mt-1.5 w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-pink-400 bg-white"
                />
              </div>
              <div>
                <label className="text-sm font-medium text-gray-700">
                  Ghi chú đặc biệt
                </label>
                <textarea
                  rows={3}
                  placeholder="Chữ trên bánh, màu sắc, yêu cầu đặc biệt..."
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  className="mt-1.5 w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-pink-400 resize-none"
                />
              </div>
            </div>

            <div className="flex gap-3">
              <button
                onClick={() => setStep("upload")}
                className="flex-1 py-3 rounded-2xl border border-gray-200 text-sm font-medium text-gray-600 hover:bg-gray-50 transition"
              >
                ← Quay lại
              </button>
              <button
                onClick={handleEstimate}
                disabled={loading}
                className={`flex-[2] py-4 rounded-2xl font-bold text-base transition shadow-md
                  ${loading ? "bg-gray-200 text-gray-400 cursor-not-allowed" : "bg-pink-600 text-white hover:bg-pink-700 active:scale-[0.98]"}`}
              >
                {loading ? "Đang tính giá..." : "Xem giá & kiểm tra kho →"}
              </button>
            </div>
          </div>
        )}

        {/* ╔══════════════════════════════════════════════════════════════════╗
            ║  BƯỚC 3 — XEM GIÁ + TRẠNG THÁI KHO                             ║
            ╚══════════════════════════════════════════════════════════════════╝ */}
        {step === "estimate" && estimate && (
          <div className="space-y-5">
            {/* Giá tổng */}
            <div className="bg-gradient-to-br from-pink-600 to-rose-500 rounded-2xl p-6 text-white text-center shadow-lg">
              <p className="text-sm opacity-75 mb-1">Giá ước tính</p>
              <p className="text-5xl font-bold tracking-tight">
                {fmt(estimate.estimatedPrice)}
              </p>
              <p className="text-xs opacity-60 mt-2">
                * Giá cuối xác nhận bởi admin
              </p>
            </div>

            {/* Breakdown */}
            <div className="bg-white rounded-2xl p-5 shadow-sm">
              <h3 className="font-bold text-gray-800 mb-3">💰 Chi tiết giá</h3>
              <div className="space-y-2 text-sm divide-y divide-gray-50">
                <div className="flex justify-between py-2">
                  <span className="text-gray-600">
                    Bánh cơ bản ({SIZES.find((s) => s.value === size)?.label})
                  </span>
                  <span className="font-semibold">
                    {fmt(estimate.breakdown.base)}
                  </span>
                </div>
                {estimate.breakdown.decor > 0 && (
                  <div className="flex justify-between py-2">
                    <span className="text-gray-600">
                      Trang trí ({DECORS.find((d) => d.value === decor)?.label})
                    </span>
                    <span className="font-semibold">
                      +{fmt(estimate.breakdown.decor)}
                    </span>
                  </div>
                )}
                {estimate.breakdown.toppings.map((t) => (
                  <div key={t.key} className="flex justify-between py-2">
                    <span className="text-gray-600">Topping {t.label}</span>
                    <span className="font-semibold">+{fmt(t.price)}</span>
                  </div>
                ))}
                <div className="flex justify-between py-3 font-bold text-pink-600 text-base">
                  <span>Tổng cộng</span>
                  <span>{fmt(estimate.breakdown.total)}</span>
                </div>
              </div>
            </div>

            {/* Trạng thái kho */}
            <div
              className={`rounded-2xl p-5 shadow-sm border-2
              ${estimate.inventory.feasible ? "bg-green-50 border-green-200" : "bg-red-50 border-red-200"}`}
            >
              <div className="flex items-center gap-2 mb-3">
                <span className="text-xl">
                  {estimate.inventory.feasible ? "✅" : "⚠️"}
                </span>
                <h3
                  className={`font-bold ${estimate.inventory.feasible ? "text-green-800" : "text-red-800"}`}
                >
                  {estimate.inventory.feasible
                    ? "Nguyên liệu đầy đủ"
                    : "Một số nguyên liệu chưa đủ"}
                </h3>
              </div>

              {estimate.inventory.feasible ? (
                <p className="text-sm text-green-700">
                  Kho hiện đủ nguyên liệu để làm bánh này ngay 🎉
                </p>
              ) : (
                <div className="space-y-2">
                  <p className="text-sm font-semibold text-red-700 mb-2">
                    Nguyên liệu đang thiếu:
                  </p>
                  {estimate.inventory.missing.map((m) => (
                    <div
                      key={m.name}
                      className="flex items-center justify-between bg-red-100 rounded-lg px-3 py-2 text-sm"
                    >
                      <span className="font-medium text-red-800">{m.name}</span>
                      <span className="text-red-600 text-xs">
                        Cần{" "}
                        <strong>
                          {m.needed} {m.unit}
                        </strong>{" "}
                        • Có{" "}
                        <strong>
                          {m.current} {m.unit}
                        </strong>
                      </span>
                    </div>
                  ))}
                  <p className="text-xs text-red-500 mt-1">
                    Bạn vẫn có thể gửi đơn. Admin sẽ xem xét và xác nhận khả
                    năng thực hiện.
                  </p>
                </div>
              )}
            </div>

            {/* Tóm tắt lựa chọn */}
            <div className="bg-white rounded-2xl p-5 shadow-sm">
              <h3 className="font-bold text-gray-800 mb-3">
                📋 Tóm tắt đơn hàng
              </h3>
              <div className="space-y-2 text-sm text-gray-600">
                <div className="flex gap-2">
                  <span className="text-gray-400 w-28 shrink-0">
                    Kích thước
                  </span>
                  <span className="font-medium">
                    {SIZES.find((s) => s.value === size)?.label}
                  </span>
                </div>
                <div className="flex gap-2">
                  <span className="text-gray-400 w-28 shrink-0">Topping</span>
                  <span className="font-medium">
                    {toppings.length
                      ? toppings
                          .map(
                            (t) =>
                              TOPPINGS.find((opt) => opt.value === t)?.label,
                          )
                          .join(", ")
                      : "Không có"}
                  </span>
                </div>
                <div className="flex gap-2">
                  <span className="text-gray-400 w-28 shrink-0">Trang trí</span>
                  <span className="font-medium">
                    {DECORS.find((d) => d.value === decor)?.label}
                  </span>
                </div>
                {deliveryDate && (
                  <div className="flex gap-2">
                    <span className="text-gray-400 w-28 shrink-0">
                      Ngày nhận
                    </span>
                    <span className="font-medium">
                      {new Date(deliveryDate).toLocaleDateString("vi-VN")}
                    </span>
                  </div>
                )}
                {note && (
                  <div className="flex gap-2">
                    <span className="text-gray-400 w-28 shrink-0">Ghi chú</span>
                    <span className="font-medium">{note}</span>
                  </div>
                )}
              </div>
            </div>

            <div className="flex gap-3">
              <button
                onClick={() => setStep("customize")}
                className="flex-1 py-3 rounded-2xl border border-gray-200 text-sm font-medium text-gray-600 hover:bg-gray-50 transition"
              >
                ← Chỉnh sửa
              </button>
              <button
                onClick={handleConfirm}
                disabled={loading}
                className={`flex-[2] py-4 rounded-2xl font-bold text-base transition shadow-md
                  ${loading ? "bg-gray-200 text-gray-400 cursor-not-allowed" : "bg-pink-600 text-white hover:bg-pink-700 active:scale-[0.98]"}`}
              >
                {loading ? "Đang gửi đơn..." : "🎂 Xác nhận đặt bánh"}
              </button>
            </div>
          </div>
        )}

        {/* ╔══════════════════════════════════════════════════════════════════╗
            ║  DONE — ĐẶT THÀNH CÔNG                                          ║
            ╚══════════════════════════════════════════════════════════════════╝ */}
        {step === "done" && (
          <div className="text-center py-10 space-y-6">
            <div className="text-7xl animate-bounce select-none">🎂</div>

            <div>
              <h2 className="text-2xl font-bold text-gray-800">
                Đặt bánh thành công!
              </h2>
              <p className="text-gray-500 mt-1 text-sm">
                Yêu cầu của bạn đã được gửi đến tiệm bánh
              </p>
            </div>

            {orderId && (
              <div className="inline-block bg-pink-50 border border-pink-200 rounded-2xl px-6 py-4">
                <p className="text-xs text-pink-500 mb-0.5">Mã yêu cầu</p>
                <p className="font-mono font-bold text-pink-800 text-xl">
                  #{orderId.slice(-8).toUpperCase()}
                </p>
              </div>
            )}

            {/* Timeline quy trình */}
            <div className="bg-amber-50 border border-amber-100 rounded-2xl p-5 text-left space-y-3">
              <h3 className="font-bold text-amber-800 text-sm">
                📬 Quy trình tiếp theo
              </h3>
              {[
                {
                  icon: "🔍",
                  label: "Admin xem xét yêu cầu của bạn",
                  status: "Chờ xử lý",
                },
                {
                  icon: "💬",
                  label: "Admin báo giá chính thức",
                  status: "Đã báo giá",
                },
                {
                  icon: "✅",
                  label: "Bạn xác nhận → Admin bắt đầu làm bánh",
                  status: "Đã chấp nhận",
                },
                {
                  icon: "🎂",
                  label: "Bánh hoàn thành → Giao đến bạn",
                  status: "Hoàn thành",
                },
              ].map((item, i) => (
                <div key={i} className="flex items-start gap-3">
                  <span className="text-lg">{item.icon}</span>
                  <div>
                    <p className="text-sm text-amber-800">{item.label}</p>
                    <p className="text-xs text-amber-500">{item.status}</p>
                  </div>
                </div>
              ))}
            </div>

            <p className="text-xs text-gray-400">
              Theo dõi trạng thái tại{" "}
              <a href="/orders" className="text-pink-500 underline">
                Đơn hàng của tôi
              </a>
            </p>

            <div className="flex gap-3">
              <a
                href="/orders"
                className="flex-1 py-3 rounded-2xl border border-gray-200 text-sm font-medium text-gray-600 hover:bg-gray-50 transition text-center"
              >
                Xem đơn hàng
              </a>
              <button
                onClick={resetAll}
                className="flex-1 py-3 rounded-2xl bg-pink-600 text-white text-sm font-bold hover:bg-pink-700 transition"
              >
                Đặt thêm bánh
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Toast notification */}
      {toast && (
        <div
          className={`fixed bottom-8 left-1/2 -translate-x-1/2 max-w-sm w-[90vw] px-5 py-3 rounded-2xl text-sm font-medium shadow-2xl z-50
          ${toast.type === "err" ? "bg-red-600 text-white" : "bg-gray-900 text-white"}`}
        >
          {toast.msg}
        </div>
      )}
    </div>
  );
}
