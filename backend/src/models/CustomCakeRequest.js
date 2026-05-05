import mongoose from "mongoose";

const customCakeRequestSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },

    // Chi tiết bánh
    description: { type: String, default: "" },
    size: { type: String },
    shape: { type: String },
    cakeFlavor: { type: String },
    topping: { type: String },
    decor: { type: String },
    colorTheme: { type: String },
    priceMin: { type: Number },
    priceMax: { type: Number },
    deliveryDate: { type: Date },
    note: { type: String },

    // Thông tin kho + giá AI tính
    aiSuggestedPrice: { type: Number },
    inventoryFeasible: { type: Boolean, default: true },
    inventoryMissing: { type: [String], default: [] },

    // Admin xử lý
    status: {
      type: String,
      enum: [
        "pending",
        "quoted",
        "accepted",
        "rejected",
        "completed",
        "cancelled",
      ],
      default: "pending",
    },
    quotedPrice: { type: Number },
    adminNote: { type: String },
  },
  { timestamps: true },
);

export default mongoose.model("CustomCakeRequest", customCakeRequestSchema);
