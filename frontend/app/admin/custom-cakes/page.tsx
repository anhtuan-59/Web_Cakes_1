"use client";
import { useEffect, useState, useCallback, Suspense } from "react";
import AdminShell from "../components/AdminShell";
import {
  adminCustomCakeApi,
  CustomCakeRequest,
  CUSTOM_STATUS,
} from "../../lib/adminApi";
import Link from "next/link";
import { useSearchParams } from "next/navigation";

function CustomCakesContent() {
  const searchParams = useSearchParams();
  const [requests, setRequests] = useState<CustomCakeRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState(
    searchParams.get("status") || "",
  );
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [toast, setToast] = useState<{
    msg: string;
    type: "ok" | "err";
  } | null>(null);

  const showToast = (msg: string, type: "ok" | "err" = "ok") => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3500);
  };

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminCustomCakeApi.getAll({
        status: statusFilter || undefined,
      });
      setRequests(res);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // ── Action handlers ──────────────────────────────────────────────────────

  const handleAction = async (id: string, action: string, label: string) => {
    if (!confirm(`Xác nhận: ${label}?`)) return;
    setActionLoading(id + action);
    try {
      await adminCustomCakeApi.action(id, action);
      showToast(`${label} thành công`);
      await fetchData();
    } catch (e: any) {
      showToast(e.message || "Lỗi thực hiện", "err");
    } finally {
      setActionLoading(null);
    }
  };

  // ── Tabs ─────────────────────────────────────────────────────────────────

  const STATUS_TABS = [
    { value: "", label: "Tất cả" },
    { value: "pending", label: "Chờ xử lý" },
    { value: "quoted", label: "Đã báo giá" },
    { value: "accepted", label: "Đã chấp nhận" },
    { value: "in_progress", label: "Đang làm" },
    { value: "completed", label: "Hoàn thành" },
    { value: "rejected", label: "Từ chối" },
  ];

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-800">Bánh Custom</h1>
          <p className="text-sm text-gray-400 mt-0.5">
            Tổng{" "}
            <span className="font-semibold text-gray-600">
              {requests.length}
            </span>{" "}
            yêu cầu
          </p>
        </div>
      </div>

      {/* Status Tabs */}
      <div className="bg-white rounded-2xl border border-gray-100 p-3">
        <div className="flex gap-1 flex-wrap">
          {STATUS_TABS.map((tab) => (
            <button
              key={tab.value}
              onClick={() => setStatusFilter(tab.value)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all whitespace-nowrap
                ${
                  statusFilter === tab.value
                    ? "bg-amber-500 text-white shadow-sm"
                    : "text-gray-500 hover:bg-gray-100"
                }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Table */}
      <div className="bg-white rounded-2xl border border-gray-100 overflow-hidden">
        {loading ? (
          <div className="flex items-center justify-center h-48">
            <div className="w-8 h-8 border-4 border-amber-500 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : requests.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 text-gray-300">
            <svg
              width="48"
              height="48"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              viewBox="0 0 24 24"
            >
              <path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2" />
              <rect x="9" y="3" width="6" height="4" rx="2" />
            </svg>
            <p className="mt-3 text-sm">Không có yêu cầu nào</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-gray-100 bg-gray-50 text-xs font-semibold text-gray-500 uppercase tracking-wide">
                  <th className="text-left px-5 py-3.5">Mã</th>
                  <th className="text-left px-5 py-3.5">Khách hàng</th>
                  <th className="text-left px-5 py-3.5">Chi tiết bánh</th>
                  <th className="text-left px-5 py-3.5">Kho</th>
                  <th className="text-left px-5 py-3.5">Giá ước tính</th>
                  <th className="text-left px-5 py-3.5">Trạng thái</th>
                  <th className="text-left px-5 py-3.5">Ngày tạo</th>
                  <th className="text-right px-5 py-3.5">Hành động</th>
                </tr>
              </thead>

              <tbody className="divide-y divide-gray-50">
                {requests.map((req) => {
                  const st = CUSTOM_STATUS[req.status] ?? {
                    label: req.status,
                    color: "text-gray-500 bg-gray-50 border-gray-200",
                  };

                  return (
                    <tr
                      key={req._id}
                      className="hover:bg-amber-50/30 transition-colors"
                    >
                      {/* Mã */}
                      <td className="px-5 py-4">
                        <span className="font-mono text-xs font-semibold text-gray-500 bg-gray-100 px-2 py-1 rounded-lg">
                          #{req._id.slice(-8).toUpperCase()}
                        </span>
                      </td>

                      {/* Khách hàng */}
                      <td className="px-5 py-4">
                        <p className="font-semibold text-gray-800 text-sm">
                          {req.user?.displayName ?? "—"}
                        </p>
                        <p className="text-xs text-gray-400">
                          {req.user?.phone ?? ""}
                        </p>
                      </td>

                      {/* Chi tiết bánh */}
                      <td className="px-5 py-4 max-w-[200px]">
                        <p className="text-sm text-gray-700 font-medium">
                          {req.size ?? "—"}
                        </p>
                        <p className="text-xs text-gray-400 truncate">
                          {req.description}
                        </p>
                      </td>

                      {/* Kho */}
                      <td className="px-5 py-4">
                        {req.inventoryFeasible === false ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-red-50 text-red-600 border border-red-200">
                            ⚠️ Thiếu
                          </span>
                        ) : req.inventoryFeasible === true ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-green-50 text-green-600 border border-green-200">
                            ✅ Đủ
                          </span>
                        ) : (
                          <span className="text-xs text-gray-300">—</span>
                        )}
                        {req.inventoryDeducted && (
                          <span className="block mt-1 text-xs text-blue-500">
                            Đã trừ kho
                          </span>
                        )}
                      </td>

                      {/* Giá */}
                      <td className="px-5 py-4">
                        <p className="text-sm font-semibold text-gray-800">
                          {req.estimatedPrice
                            ? req.estimatedPrice.toLocaleString("vi-VN") + "đ"
                            : "—"}
                        </p>
                        {req.quotedPrice && (
                          <p className="text-xs text-amber-600 font-medium">
                            Báo giá: {req.quotedPrice.toLocaleString("vi-VN")}đ
                          </p>
                        )}
                      </td>

                      {/* Trạng thái */}
                      <td className="px-5 py-4">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium border ${st.color}`}
                        >
                          {st.label}
                        </span>
                      </td>

                      {/* Ngày */}
                      <td className="px-5 py-4 text-xs text-gray-400">
                        {new Date(req.createdAt).toLocaleDateString("vi-VN")}
                      </td>

                      {/* Hành động */}
                      <td className="px-5 py-4 text-right">
                        <div className="flex items-center justify-end gap-1.5 flex-wrap">
                          {/* Chấp nhận (pending / quoted) */}
                          {(req.status === "pending" ||
                            req.status === "quoted") && (
                            <button
                              onClick={() =>
                                handleAction(
                                  req._id,
                                  "accept",
                                  "Chấp nhận & trừ kho",
                                )
                              }
                              disabled={actionLoading === req._id + "accept"}
                              className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-green-100 text-green-700 hover:bg-green-200 transition disabled:opacity-50"
                            >
                              ✅ Chấp nhận
                            </button>
                          )}

                          {/* Từ chối (pending / quoted) */}
                          {(req.status === "pending" ||
                            req.status === "quoted") && (
                            <button
                              onClick={() =>
                                handleAction(req._id, "reject", "Từ chối")
                              }
                              disabled={actionLoading === req._id + "reject"}
                              className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-red-100 text-red-700 hover:bg-red-200 transition disabled:opacity-50"
                            >
                              ✕ Từ chối
                            </button>
                          )}

                          {/* Bắt đầu làm (accepted) */}
                          {req.status === "accepted" && (
                            <button
                              onClick={() =>
                                handleAction(
                                  req._id,
                                  "start",
                                  "Bắt đầu làm bánh",
                                )
                              }
                              disabled={actionLoading === req._id + "start"}
                              className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-blue-100 text-blue-700 hover:bg-blue-200 transition disabled:opacity-50"
                            >
                              🔥 Bắt đầu làm
                            </button>
                          )}

                          {/* Hoàn thành (in_progress) */}
                          {req.status === "in_progress" && (
                            <button
                              onClick={() =>
                                handleAction(
                                  req._id,
                                  "complete",
                                  "Đánh dấu hoàn thành",
                                )
                              }
                              disabled={actionLoading === req._id + "complete"}
                              className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-amber-100 text-amber-700 hover:bg-amber-200 transition disabled:opacity-50"
                            >
                              🎂 Hoàn thành
                            </button>
                          )}

                          {/* Chi tiết */}
                          <Link
                            href={`/admin/custom-cakes/${req._id}`}
                            className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-gray-100 text-gray-600 hover:bg-gray-200 transition"
                          >
                            Chi tiết →
                          </Link>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Toast */}
      {toast && (
        <div
          className={`fixed bottom-6 left-1/2 -translate-x-1/2 px-5 py-3 rounded-xl text-sm font-medium shadow-xl z-50
          ${toast.type === "err" ? "bg-red-600 text-white" : "bg-gray-900 text-white"}`}
        >
          {toast.msg}
        </div>
      )}
    </div>
  );
}

export default function CustomCakesPage() {
  return (
    <AdminShell>
      <Suspense
        fallback={
          <div className="flex items-center justify-center h-48">
            <div className="w-8 h-8 border-4 border-amber-500 border-t-transparent rounded-full animate-spin" />
          </div>
        }
      >
        <CustomCakesContent />
      </Suspense>
    </AdminShell>
  );
}
