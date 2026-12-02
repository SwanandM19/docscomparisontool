"use client";

import React, { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import {
  Loader2,
  AlertTriangle,
  RefreshCcw,
  UserPlus,
  Trash2,
  KeyRound,
  ShieldCheck,
  ShieldOff,
  UserX,
  UserCheck,
  ChevronDown,
  ChevronRight,
  Search,
  Users,
  Activity,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  getAdminUsers,
  getAdminUserActivity,
  createAdminUser,
  updateAdminUser,
  removeAdminUser,
  ApiClientError,
  type AdminUserDto,
  type AdminUserActivity,
} from "@/lib/api-client";
import { useSession } from "@/lib/hooks/use-session";

const fmt = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit" })
    : "Never";

export default function AdminUsers() {
  const { user: me } = useSession();
  const [users, setUsers] = useState<AdminUserDto[]>([]);
  const [seatLimit, setSeatLimit] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [actingOn, setActingOn] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [activity, setActivity] = useState<AdminUserActivity | null>(null);
  const [activityLoading, setActivityLoading] = useState(false);

  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState({ name: "", email: "", password: "", role: "user" as "admin" | "user" });
  const [adding, setAdding] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await getAdminUsers();
      setUsers(res.users);
      setSeatLimit(res.seatLimit);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to load users.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const fail = (err: unknown, fallback: string) =>
    setError(err instanceof ApiClientError ? err.message : fallback);

  const run = async (id: string, fn: () => Promise<unknown>, okMsg: string, fallback: string) => {
    setActingOn(id);
    setError(null);
    setNotice(null);
    try {
      await fn();
      setNotice(okMsg);
      await load();
    } catch (err) {
      fail(err, fallback);
    } finally {
      setActingOn(null);
    }
  };

  const toggleExpand = async (id: string) => {
    if (expanded === id) {
      setExpanded(null);
      return;
    }
    setExpanded(id);
    setActivity(null);
    setActivityLoading(true);
    try {
      setActivity(await getAdminUserActivity(id));
    } catch (err) {
      fail(err, "Failed to load activity.");
    } finally {
      setActivityLoading(false);
    }
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdding(true);
    setError(null);
    setNotice(null);
    try {
      await createAdminUser(form);
      setNotice(`Added ${form.email}.`);
      setForm({ name: "", email: "", password: "", role: "user" });
      setShowAdd(false);
      await load();
    } catch (err) {
      fail(err, "Failed to add user.");
    } finally {
      setAdding(false);
    }
  };

  const resetPassword = (u: AdminUserDto) => {
    const pw = window.prompt(`New password for ${u.email} (min 8 chars, with a letter and a number):`);
    if (!pw) return;
    run(u.id, () => updateAdminUser(u.id, { newPassword: pw }), `Password reset for ${u.email}.`, "Failed to reset password.");
  };

  const remove = (u: AdminUserDto) => {
    if (!window.confirm(`Remove ${u.name} (${u.email})? This can't be undone.`)) return;
    run(u.id, () => removeAdminUser(u.id), `Removed ${u.email}.`, "Failed to remove user.");
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? users.filter((u) => u.name.toLowerCase().includes(q) || u.email.includes(q)) : users;
  }, [users, query]);

  const activeCount = users.filter((u) => u.active).length;
  const totalActions = users.reduce((n, u) => n + u.actionCount, 0);

  return (
    <div className="stagger-children space-y-6">
      <div className="flex items-start justify-between mb-2 flex-wrap gap-3">
        <div>
          <h2 className="text-2xl font-bold tracking-tight">Admin Only</h2>
          <p className="text-muted-foreground mt-1">Manage every user, see their usage and activity</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={load} className="text-xs gap-1.5">
            <RefreshCcw className="w-3.5 h-3.5" /> Refresh
          </Button>
          <Button size="sm" onClick={() => setShowAdd((v) => !v)} className="text-xs gap-1.5">
            <UserPlus className="w-3.5 h-3.5" /> Add user
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {[
          { icon: Users, label: "Total users", value: users.length },
          { icon: UserCheck, label: seatLimit ? `Active (limit ${seatLimit})` : "Active", value: activeCount },
          { icon: Activity, label: "Total actions", value: totalActions },
        ].map(({ icon: Icon, label, value }) => (
          <div key={label} className="bg-card rounded-2xl border border-border/60 p-4 flex items-center gap-3">
            <Icon className="w-5 h-5 text-brand" />
            <div>
              <p className="text-xl font-bold leading-none">{value}</p>
              <p className="text-xs text-muted-foreground mt-1">{label}</p>
            </div>
          </div>
        ))}
      </div>

      {showAdd && (
        <form onSubmit={handleAdd} className="bg-card rounded-2xl border border-border/60 p-5 grid gap-3 sm:grid-cols-5">
          <Input required placeholder="Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <Input required type="email" placeholder="Work email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          <Input required type="text" placeholder="Password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
          <select
            value={form.role}
            onChange={(e) => setForm({ ...form, role: e.target.value as "admin" | "user" })}
            className="h-9 rounded-md border border-input bg-background px-2 text-sm"
          >
            <option value="user">User</option>
            <option value="admin">Admin</option>
          </select>
          <Button type="submit" disabled={adding} className="text-xs gap-1.5">
            {adding ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <UserPlus className="w-3.5 h-3.5" />} Create
          </Button>
        </form>
      )}

      {notice && <p className="text-sm text-success">{notice}</p>}
      {error && (
        <p className="text-sm text-destructive flex items-center gap-2">
          <AlertTriangle className="w-4 h-4" /> {error}
        </p>
      )}

      <div className="relative max-w-sm">
        <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
        <Input className="pl-9" placeholder="Search name or email" value={query} onChange={(e) => setQuery(e.target.value)} />
      </div>

      <div className="bg-card rounded-2xl border border-border/60 overflow-x-auto">
        {loading ? (
          <div className="flex flex-col items-center justify-center py-20 gap-3">
            <Loader2 className="w-6 h-6 text-brand animate-spin" />
            <p className="text-sm text-muted-foreground">Loading users…</p>
          </div>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-muted-foreground border-b border-border/60">
                <th className="px-4 py-3 font-medium">User</th>
                <th className="px-4 py-3 font-medium">Role</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium text-right">Actions</th>
                <th className="px-4 py-3 font-medium text-right">Logins</th>
                <th className="px-4 py-3 font-medium">Last active</th>
                <th className="px-4 py-3 font-medium text-right">Manage</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/40">
              {filtered.map((u) => {
                const isSelf = u.id === me?.id;
                const busy = actingOn === u.id;
                return (
                  <Fragment key={u.id}>
                    <tr className="hover:bg-muted/30">
                      <td className="px-4 py-3">
                        <button onClick={() => toggleExpand(u.id)} className="flex items-center gap-2 text-left">
                          {expanded === u.id ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                          <span>
                            <span className="font-semibold block">{u.name}{isSelf && " (you)"}</span>
                            <span className="text-xs text-muted-foreground">{u.email}</span>
                          </span>
                        </button>
                      </td>
                      <td className="px-4 py-3">
                        <Badge variant="secondary" className="text-[10px] font-bold capitalize">{u.role}</Badge>
                      </td>
                      <td className="px-4 py-3">
                        <span className={u.active ? "text-success text-xs font-medium" : "text-destructive text-xs font-medium"}>
                          {u.active ? "Active" : "Disabled"}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">{u.actionCount}</td>
                      <td className="px-4 py-3 text-right tabular-nums">{u.loginCount}</td>
                      <td className="px-4 py-3 text-xs text-muted-foreground whitespace-nowrap">{fmt(u.lastActivityAt ?? u.lastLoginAt)}</td>
                      <td className="px-4 py-3">
                        <div className="flex justify-end gap-1.5">
                          <Button
                            size="sm" variant="outline" disabled={busy || isSelf}
                            title={u.role === "admin" ? "Make regular user" : "Make admin"}
                            onClick={() => run(u.id, () => updateAdminUser(u.id, { role: u.role === "admin" ? "user" : "admin" }), `Updated role for ${u.email}.`, "Failed to change role.")}
                          >
                            {u.role === "admin" ? <ShieldOff className="w-3.5 h-3.5" /> : <ShieldCheck className="w-3.5 h-3.5" />}
                          </Button>
                          <Button
                            size="sm" variant="outline" disabled={busy || isSelf}
                            title={u.active ? "Disable account" : "Enable account"}
                            onClick={() => run(u.id, () => updateAdminUser(u.id, { active: !u.active }), `${u.active ? "Disabled" : "Enabled"} ${u.email}.`, "Failed to update status.")}
                          >
                            {u.active ? <UserX className="w-3.5 h-3.5" /> : <UserCheck className="w-3.5 h-3.5" />}
                          </Button>
                          <Button size="sm" variant="outline" disabled={busy} title="Reset password" onClick={() => resetPassword(u)}>
                            <KeyRound className="w-3.5 h-3.5" />
                          </Button>
                          <Button
                            size="sm" variant="outline" disabled={busy || isSelf} title="Remove user"
                            onClick={() => remove(u)}
                            className="text-destructive border-destructive/30 hover:bg-destructive/10"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                    {expanded === u.id && (
                      <tr>
                        <td colSpan={7} className="bg-muted/20 px-6 py-4">
                          {activityLoading || !activity ? (
                            <Loader2 className="w-4 h-4 animate-spin text-brand" />
                          ) : (
                            <div className="grid gap-4 md:grid-cols-[220px_1fr]">
                              <div>
                                <p className="text-xs font-semibold mb-2">Usage by feature</p>
                                {activity.breakdown.length === 0 && <p className="text-xs text-muted-foreground">No activity yet.</p>}
                                {activity.breakdown.map((b) => (
                                  <div key={b.action} className="flex justify-between text-xs py-0.5">
                                    <span className="truncate pr-2">{b.action}</span>
                                    <span className="tabular-nums font-medium">{b.count}</span>
                                  </div>
                                ))}
                                <p className="text-[10px] text-muted-foreground mt-3">Joined {fmt(u.createdAt)}</p>
                                <p className="text-[10px] text-muted-foreground">Last login {fmt(u.lastLoginAt)}</p>
                              </div>
                              <div>
                                <p className="text-xs font-semibold mb-2">Recent activity</p>
                                <div className="max-h-64 overflow-y-auto divide-y divide-border/40">
                                  {activity.activity.map((a) => (
                                    <div key={a.id} className="py-1.5 text-xs flex gap-3">
                                      <span className="text-muted-foreground whitespace-nowrap w-36 shrink-0">{fmt(a.createdAt)}</span>
                                      <span className="font-medium w-48 shrink-0 truncate">{a.action}</span>
                                      <span className="text-muted-foreground truncate">{a.documentName}</span>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            </div>
                          )}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-sm text-muted-foreground">No users found.</td>
                </tr>
              )}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
