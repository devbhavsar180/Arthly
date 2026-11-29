"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ShieldCheck,
  Users,
  Tags,
  Megaphone,
  Sliders,
  Activity,
  Lock,
  Plus,
  Trash2,
  Send,
  Search,
  UserCheck,
  UserX,
  KeyRound,
  Database,
  ArrowUpDown,
  Copy,
  Check,
  X,
  AlertTriangle,
} from "lucide-react";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from "recharts";
import { AppShell } from "@/components/layout/AppShell";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import {
  AdminAnnouncementItem,
  AdminBudgetRecordOut,
  AdminDashboardStats,
  AdminTransactionRecordOut,
  AdminUserItem,
  AppConfigItem,
  SystemCategoryItem,
  TransactionType,
} from "@/types";

type AdminTab = "overview" | "users" | "records" | "categories" | "announcements" | "configs" | "logs";

export default function AdminPanelPage() {
  const { user } = useAuth();
  const [tab, setTab] = useState<AdminTab>("overview");
  const [stats, setStats] = useState<AdminDashboardStats | null>(null);

  // Users State
  const [users, setUsers] = useState<AdminUserItem[]>([]);
  const [userSearch, setUserSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [tempPasswordModal, setTempPasswordModal] = useState<{
    userName: string;
    tempPass: string;
  } | null>(null);
  const [copiedPass, setCopiedPass] = useState(false);

  // Records Management State
  const [recordSubTab, setRecordSubTab] = useState<"transactions" | "budgets">("transactions");
  const [recordsLoading, setRecordsLoading] = useState(false);
  const [adminTransactions, setAdminTransactions] = useState<AdminTransactionRecordOut[]>([]);
  const [adminBudgets, setAdminBudgets] = useState<AdminBudgetRecordOut[]>([]);
  const [txTypeFilter, setTxTypeFilter] = useState<string>("");
  const [txSearch, setTxSearch] = useState<string>("");

  // Categories State
  const [categories, setCategories] = useState<SystemCategoryItem[]>([]);
  const [newCatName, setNewCatName] = useState("");
  const [newCatType, setNewCatType] = useState<TransactionType>("EXPENSE");
  const [newCatColor, setNewCatColor] = useState("#2563EB");

  // Announcements State
  const [announcements, setAnnouncements] = useState<AdminAnnouncementItem[]>([]);
  const [annTitle, setAnnTitle] = useState("");
  const [annMsg, setAnnMsg] = useState("");
  const [annSeverity, setAnnSeverity] = useState("info");

  // Configs & Logs
  const [configs, setConfigs] = useState<AppConfigItem[]>([]);
  const [logs, setLogs] = useState<{ admin_logs: any[]; system_logs: any[] }>({
    admin_logs: [],
    system_logs: [],
  });

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState("");

  const loadAll = useCallback(async () => {
    if (user?.role !== "ADMIN") return;
    setLoading(true);
    setError("");
    try {
      const [dashRes, usersRes, catRes, annRes, cfgRes, logRes] = await Promise.all([
        api.getAdminDashboard(),
        api.getAdminUsers({ search: userSearch || undefined, status_filter: statusFilter }),
        api.listSystemCategories(),
        api.listAdminAnnouncements(),
        api.listAdminConfigs(),
        api.getAdminLogs(),
      ]);
      setStats(dashRes);
      setUsers(usersRes);
      setCategories(catRes);
      setAnnouncements(annRes);
      setConfigs(cfgRes);
      setLogs(logRes);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load admin console.");
    } finally {
      setLoading(false);
    }
  }, [user?.role, userSearch, statusFilter]);

  const loadRecords = useCallback(async () => {
    if (user?.role !== "ADMIN") return;
    setRecordsLoading(true);
    try {
      if (recordSubTab === "transactions") {
        const txs = await api.adminListTransactions({
          type: txTypeFilter || undefined,
          search: txSearch || undefined,
          limit: 100,
        });
        setAdminTransactions(txs);
      } else {
        const bgts = await api.adminListBudgets({ limit: 100 });
        setAdminBudgets(bgts);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load database records.");
    } finally {
      setRecordsLoading(false);
    }
  }, [user?.role, recordSubTab, txTypeFilter, txSearch]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (tab === "records") {
      loadRecords();
    }
  }, [tab, loadRecords]);

  // User Management Handlers
  const handleToggleUserStatus = async (targetUser: AdminUserItem) => {
    try {
      await api.updateAdminUserStatus(targetUser.id, !targetUser.is_active);
      setFeedback(`User ${targetUser.full_name} status updated.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to update user status.");
    }
  };

  const handleResetPassword = async (targetUser: AdminUserItem) => {
    if (!window.confirm(`Generate a secure temporary password for ${targetUser.full_name}?`)) {
      return;
    }
    try {
      const res = await api.adminResetUserPassword(targetUser.id);
      setTempPasswordModal({
        userName: targetUser.full_name,
        tempPass: res.temporary_password,
      });
      setCopiedPass(false);
      setFeedback(`Temporary password generated for ${targetUser.full_name}.`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to reset password.");
    }
  };

  const handleDeleteUser = async (targetUser: AdminUserItem) => {
    if (
      !window.confirm(
        `PERMANENTLY DELETE user ${targetUser.full_name} (${targetUser.email}) and all their associated financial records? This action cannot be undone.`
      )
    ) {
      return;
    }
    try {
      await api.adminDeleteUser(targetUser.id);
      setFeedback(`User ${targetUser.full_name} was deleted successfully.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to delete user.");
    }
  };

  // Record Deletion Handlers
  const handleDeleteTransaction = async (txId: string) => {
    if (!window.confirm("Are you sure you want to delete this transaction record?")) return;
    try {
      await api.adminDeleteTransaction(txId);
      setFeedback("Transaction record deleted.");
      loadRecords();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to delete transaction.");
    }
  };

  const handleDeleteBudget = async (budgetId: string) => {
    if (!window.confirm("Are you sure you want to delete this budget record?")) return;
    try {
      await api.adminDeleteBudget(budgetId);
      setFeedback("Budget record deleted.");
      loadRecords();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to delete budget.");
    }
  };

  // Category Handlers
  const handleCreateSystemCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCatName.trim()) return;
    try {
      await api.createSystemCategory({
        name: newCatName.trim(),
        type: newCatType,
        color: newCatColor,
        icon: "tag",
      });
      setNewCatName("");
      setFeedback("Global default category created.");
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to create system category.");
    }
  };

  const handleDeleteSystemCategory = async (id: string) => {
    try {
      await api.deleteSystemCategory(id);
      setFeedback("Global category deleted.");
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not delete category.");
    }
  };

  // Broadcast Handler
  const handleBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!annTitle.trim() || !annMsg.trim()) return;
    try {
      const res = await api.createAdminAnnouncement({
        title: annTitle.trim(),
        message: annMsg.trim(),
        severity: annSeverity,
      });
      setAnnTitle("");
      setAnnMsg("");
      setFeedback(`Announcement sent to ${res.recipients_count} active user(s).`);
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to send announcement.");
    }
  };

  const tabs: { id: AdminTab; label: string; icon: React.ReactNode }[] = [
    { id: "overview", label: "Overview", icon: <ShieldCheck className="w-4 h-4" /> },
    { id: "users", label: "Users", icon: <Users className="w-4 h-4" /> },
    { id: "records", label: "Database Records", icon: <Database className="w-4 h-4" /> },
    { id: "categories", label: "Categories", icon: <Tags className="w-4 h-4" /> },
    { id: "announcements", label: "Announcements", icon: <Megaphone className="w-4 h-4" /> },
    { id: "configs", label: "Feature Flags", icon: <Sliders className="w-4 h-4" /> },
    { id: "logs", label: "Audit Logs", icon: <Activity className="w-4 h-4" /> },
  ];

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
              Arthly Admin Control Center
            </h1>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Platform metrics, user governance, database record management, and system audits
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-sage-50 dark:bg-emerald-950/60 border border-sage-200 dark:border-emerald-800 text-sage-700 dark:text-emerald-300 text-xs font-semibold">
            <Lock className="w-3.5 h-3.5" />
            RBAC Authenticated Admin Session
          </span>
        </div>

        {/* Navigation Tabs */}
        <div className="flex flex-wrap gap-2 bg-white dark:bg-slate-900 p-2 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-card">
          {tabs.map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold transition-all ${
                tab === t.id
                  ? "bg-brand-600 text-white shadow-xs"
                  : "text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
              }`}
            >
              {t.icon}
              <span>{t.label}</span>
            </button>
          ))}
        </div>

        {error && (
          <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 text-xs font-medium text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )}
        {feedback && (
          <div className="p-3.5 rounded-xl bg-brand-50 dark:bg-brand-950/50 border border-brand-200 dark:border-brand-900 text-xs font-medium text-brand-800 dark:text-brand-300">
            {feedback}
          </div>
        )}

        {/* 1. OVERVIEW TAB */}
        {tab === "overview" && stats && (
          <div className="space-y-6">
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-card">
                <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Total Users</p>
                <p className="text-2xl font-bold text-slate-900 dark:text-white mt-1">{stats.total_users}</p>
                <p className="text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold mt-0.5">
                  +{stats.new_registrations_7d} this week
                </p>
              </div>
              <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-card">
                <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Active Users</p>
                <p className="text-2xl font-bold text-emerald-600 dark:text-emerald-400 mt-1">{stats.active_users}</p>
                <p className="text-[11px] text-slate-400 mt-0.5">{stats.active_last_30d} past 30 days</p>
              </div>
              <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-card">
                <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Inactive Users</p>
                <p className="text-2xl font-bold text-slate-500 mt-1">{stats.inactive_users ?? 0}</p>
                <p className="text-[11px] text-slate-400 mt-0.5">Accounts disabled</p>
              </div>
              <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-card">
                <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Transactions</p>
                <p className="text-2xl font-bold text-brand-600 dark:text-brand-400 mt-1">
                  {stats.total_transactions_count}
                </p>
                <p className="text-[11px] text-slate-400 mt-0.5">Total recorded</p>
              </div>
              <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-card">
                <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Categories</p>
                <p className="text-2xl font-bold text-indigo-600 dark:text-indigo-400 mt-1">
                  {stats.total_categories_count ?? 0}
                </p>
                <p className="text-[11px] text-slate-400 mt-0.5">Global + Custom</p>
              </div>
              <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-card">
                <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Bank Accounts</p>
                <p className="text-2xl font-bold text-purple-600 dark:text-purple-400 mt-1">
                  {stats.total_bank_accounts_count ?? 0}
                </p>
                <p className="text-[11px] text-slate-400 mt-0.5">Reconciled</p>
              </div>
            </div>

            {/* 7-Day Trend Chart */}
            <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-card">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white mb-4">
                7-Day New Registrations Trajectory
              </h2>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={stats.registration_trend}>
                    <defs>
                      <linearGradient id="regGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#2563EB" stopOpacity={0.4} />
                        <stop offset="95%" stopColor="#2563EB" stopOpacity={0.0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
                    <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Area
                      type="monotone"
                      dataKey="count"
                      stroke="#2563EB"
                      strokeWidth={2}
                      fillOpacity={1}
                      fill="url(#regGrad)"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        )}

        {/* 2. USERS TAB */}
        {tab === "users" && (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row gap-3">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Search by full name, email, or mobile..."
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  className="w-full pl-10 pr-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-500/20"
                />
              </div>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-slate-800 dark:text-slate-200"
              >
                <option value="ALL">All Accounts</option>
                <option value="active">Active Only</option>
                <option value="inactive">Inactive Only</option>
                <option value="verified">Verified Mobile Only</option>
              </select>
            </div>

            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-card overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-100 dark:border-slate-800 text-slate-500 font-semibold">
                    <tr>
                      <th className="px-4 py-3">User</th>
                      <th className="px-4 py-3">Contact</th>
                      <th className="px-4 py-3">Role</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3">Registered</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {users.map((u) => (
                      <tr key={u.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="px-4 py-3 font-semibold text-slate-900 dark:text-white">
                          {u.full_name}
                        </td>
                        <td className="px-4 py-3">
                          <p className="text-slate-800 dark:text-slate-200">{u.email}</p>
                          <p className="text-slate-400 font-mono text-[11px]">{u.mobile_number || "—"}</p>
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                              u.role === "ADMIN"
                                ? "bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300"
                                : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                            }`}
                          >
                            {u.role}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                              u.is_active
                                ? "bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300"
                                : "bg-rose-50 dark:bg-rose-950 text-rose-700 dark:text-rose-300"
                            }`}
                          >
                            {u.is_active ? "Active" : "Disabled"}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-slate-400 font-mono text-[11px]">
                          {new Date(u.created_at).toLocaleDateString()}
                        </td>
                        <td className="px-4 py-3 text-right space-x-1 whitespace-nowrap">
                          {/* Toggle Active */}
                          <button
                            type="button"
                            onClick={() => handleToggleUserStatus(u)}
                            className={`p-1.5 rounded-lg text-xs font-semibold ${
                              u.is_active
                                ? "text-slate-500 hover:text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/40"
                                : "text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/40"
                            }`}
                            title={u.is_active ? "Deactivate User" : "Activate User"}
                          >
                            {u.is_active ? <UserX className="w-4 h-4" /> : <UserCheck className="w-4 h-4" />}
                          </button>

                          {/* Reset Password */}
                          <button
                            type="button"
                            onClick={() => handleResetPassword(u)}
                            className="p-1.5 rounded-lg text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-950/40"
                            title="Generate Temporary Password"
                          >
                            <KeyRound className="w-4 h-4" />
                          </button>

                          {/* Delete User */}
                          <button
                            type="button"
                            onClick={() => handleDeleteUser(u)}
                            className="p-1.5 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                            title="Delete User"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* 3. DATABASE RECORDS TAB */}
        {tab === "records" && (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex gap-2 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                <button
                  type="button"
                  onClick={() => setRecordSubTab("transactions")}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                    recordSubTab === "transactions"
                      ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs"
                      : "text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                  }`}
                >
                  Transactions Records ({adminTransactions.length})
                </button>
                <button
                  type="button"
                  onClick={() => setRecordSubTab("budgets")}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                    recordSubTab === "budgets"
                      ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs"
                      : "text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                  }`}
                >
                  Budget Limits ({adminBudgets.length})
                </button>
              </div>

              {recordSubTab === "transactions" && (
                <div className="flex items-center gap-2">
                  <select
                    value={txTypeFilter}
                    onChange={(e) => setTxTypeFilter(e.target.value)}
                    className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium"
                  >
                    <option value="">All Types</option>
                    <option value="EXPENSE">Expense Only</option>
                    <option value="INCOME">Income Only</option>
                  </select>
                  <input
                    type="text"
                    placeholder="Filter description..."
                    value={txSearch}
                    onChange={(e) => setTxSearch(e.target.value)}
                    className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                  />
                </div>
              )}
            </div>

            {recordsLoading ? (
              <div className="p-8 text-center text-slate-400 text-xs">Loading database records...</div>
            ) : recordSubTab === "transactions" ? (
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-card overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-100 dark:border-slate-800 text-slate-500 font-semibold">
                      <tr>
                        <th className="px-4 py-3">Date</th>
                        <th className="px-4 py-3">User</th>
                        <th className="px-4 py-3">Type</th>
                        <th className="px-4 py-3">Category</th>
                        <th className="px-4 py-3">Description</th>
                        <th className="px-4 py-3">Amount</th>
                        <th className="px-4 py-3 text-right">Delete</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {adminTransactions.map((tx) => (
                        <tr key={tx.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                          <td className="px-4 py-3 font-mono text-[11px] text-slate-500">{tx.date}</td>
                          <td className="px-4 py-3 font-semibold text-slate-900 dark:text-white">
                            {tx.user_name || tx.user_id.slice(0, 8)}
                          </td>
                          <td className="px-4 py-3">
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                tx.type === "INCOME"
                                  ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"
                                  : "bg-rose-50 text-rose-700 dark:bg-rose-950 dark:text-rose-300"
                              }`}
                            >
                              {tx.type}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{tx.category_name || "—"}</td>
                          <td className="px-4 py-3 text-slate-600 dark:text-slate-400 max-w-xs truncate">
                            {tx.description || "—"}
                          </td>
                          <td className="px-4 py-3 font-bold font-mono text-slate-900 dark:text-white">
                            ₹{tx.amount.toFixed(2)}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <button
                              type="button"
                              onClick={() => handleDeleteTransaction(tx.id)}
                              className="p-1 text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-card overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-100 dark:border-slate-800 text-slate-500 font-semibold">
                      <tr>
                        <th className="px-4 py-3">Period</th>
                        <th className="px-4 py-3">User</th>
                        <th className="px-4 py-3">Overall Limit</th>
                        <th className="px-4 py-3">Created</th>
                        <th className="px-4 py-3 text-right">Delete</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {adminBudgets.map((b) => (
                        <tr key={b.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                          <td className="px-4 py-3 font-semibold text-slate-900 dark:text-white">
                            {b.month} / {b.year}
                          </td>
                          <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{b.user_name || b.user_id.slice(0, 8)}</td>
                          <td className="px-4 py-3 font-mono font-bold text-slate-900 dark:text-white">
                            {b.overall_limit ? `₹${b.overall_limit.toFixed(2)}` : "Category based"}
                          </td>
                          <td className="px-4 py-3 text-slate-400 font-mono text-[11px]">
                            {new Date(b.created_at).toLocaleDateString()}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <button
                              type="button"
                              onClick={() => handleDeleteBudget(b.id)}
                              className="p-1 text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}

        {/* 4. CATEGORIES TAB */}
        {tab === "categories" && (
          <div className="space-y-4">
            <form
              onSubmit={handleCreateSystemCategory}
              className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-card flex flex-wrap gap-3 items-center"
            >
              <input
                type="text"
                required
                value={newCatName}
                onChange={(e) => setNewCatName(e.target.value)}
                placeholder="New global category name"
                className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs flex-1 min-w-[200px]"
              />
              <select
                value={newCatType}
                onChange={(e) => setNewCatType(e.target.value as TransactionType)}
                className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold"
              >
                <option value="EXPENSE">Expense</option>
                <option value="INCOME">Income</option>
              </select>
              <input
                type="color"
                value={newCatColor}
                onChange={(e) => setNewCatColor(e.target.value)}
                className="w-9 h-9 p-0.5 rounded-xl border border-slate-200 cursor-pointer"
              />
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold shadow-xs"
              >
                Create Category
              </button>
            </form>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {categories.map((c) => (
                <div
                  key={c.id}
                  className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 flex items-center justify-between"
                >
                  <div className="flex items-center gap-2">
                    <span className="w-3 h-3 rounded-full" style={{ backgroundColor: c.color }} />
                    <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">{c.name}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeleteSystemCategory(c.id)}
                    className="p-1 text-slate-400 hover:text-rose-600"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 5. ANNOUNCEMENTS TAB */}
        {tab === "announcements" && (
          <div className="space-y-4">
            <form
              onSubmit={handleBroadcast}
              className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-card space-y-3"
            >
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">Broadcast System Announcement</h2>
              <input
                type="text"
                required
                value={annTitle}
                onChange={(e) => setAnnTitle(e.target.value)}
                placeholder="Announcement Title"
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
              />
              <textarea
                required
                rows={3}
                value={annMsg}
                onChange={(e) => setAnnMsg(e.target.value)}
                placeholder="Announcement Message content..."
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
              />
              <div className="flex justify-between items-center">
                <select
                  value={annSeverity}
                  onChange={(e) => setAnnSeverity(e.target.value)}
                  className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                >
                  <option value="info">Info</option>
                  <option value="warning">Warning</option>
                  <option value="success">Success</option>
                </select>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <Send className="w-3.5 h-3.5" /> Broadcast to All Users
                </button>
              </div>
            </form>
          </div>
        )}

        {/* 6. CONFIGS TAB */}
        {tab === "configs" && (
          <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-card space-y-3">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">Global Feature Flags & Killswitches</h2>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {configs.map((cfg) => (
                <div key={cfg.key} className="py-3 flex items-center justify-between text-xs">
                  <div>
                    <p className="font-mono font-bold text-slate-800 dark:text-slate-200">{cfg.key}</p>
                    <p className="text-slate-400 text-[11px] mt-0.5">Runtime feature toggle</p>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      const next = cfg.value === "true" ? "false" : "true";
                      await api.updateAdminConfig(cfg.key, next);
                      loadAll();
                    }}
                    className={`px-3 py-1 rounded-lg font-bold text-xs ${
                      cfg.value === "true"
                        ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"
                        : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400"
                    }`}
                  >
                    {cfg.value.toUpperCase()}
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 7. AUDIT LOGS TAB */}
        {tab === "logs" && (
          <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-card space-y-4">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">Security & Administrative Audit Logs</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-100 dark:border-slate-800 text-slate-500 font-semibold">
                  <tr>
                    <th className="px-4 py-2.5">Time</th>
                    <th className="px-4 py-2.5">Admin ID</th>
                    <th className="px-4 py-2.5">Action</th>
                    <th className="px-4 py-2.5">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono text-[11px]">
                  {logs.admin_logs.map((al) => (
                    <tr key={al.id}>
                      <td className="px-4 py-2.5 text-slate-400">{new Date(al.created_at).toLocaleString()}</td>
                      <td className="px-4 py-2.5 text-slate-700 dark:text-slate-300">{al.admin_user_id.slice(0, 8)}</td>
                      <td className="px-4 py-2.5 font-bold text-indigo-600 dark:text-indigo-400">{al.action}</td>
                      <td className="px-4 py-2.5 text-slate-600 dark:text-slate-400">{al.details || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Temporary Password Modal */}
        {tempPasswordModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
            <div className="w-full max-w-sm bg-white dark:bg-slate-900 rounded-3xl p-6 shadow-2xl border border-slate-200 dark:border-slate-800 space-y-4 animate-in fade-in zoom-in-95">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-indigo-600 dark:text-indigo-400">
                  <KeyRound className="w-5 h-5" />
                  <h3 className="font-bold text-slate-900 dark:text-white text-base">Temporary Password</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setTempPasswordModal(null)}
                  className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                A secure temporary password was created for <strong>{tempPasswordModal.userName}</strong>. Provide this code securely to the user:
              </p>
              <div className="flex items-center gap-2 p-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                <input
                  type="text"
                  readOnly
                  value={tempPasswordModal.tempPass}
                  className="w-full bg-transparent font-mono font-bold text-sm text-indigo-600 dark:text-indigo-400 select-all outline-none"
                />
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(tempPasswordModal.tempPass);
                    setCopiedPass(true);
                    setTimeout(() => setCopiedPass(false), 2000);
                  }}
                  className="p-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-300 hover:bg-indigo-100"
                  title="Copy password"
                >
                  {copiedPass ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                </button>
              </div>
              <button
                type="button"
                onClick={() => setTempPasswordModal(null)}
                className="w-full py-2.5 rounded-xl bg-slate-900 dark:bg-indigo-600 text-white text-xs font-semibold"
              >
                Done
              </button>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
