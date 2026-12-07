"use client";

import type { ExtractedDocumentData, DocumentKind } from "@/types/document";
import type { SessionUser, UserRecord } from "@/types/user";
import type {
  ComparisonMode,
  FieldDiff,
  LineItemDiff,
  ComparisonScore,
  ToleranceRuleInput,
  ChatMessageRecord,
} from "@/types/comparison";
import type {
  IntelligentSourceFile,
  IntelligentDocumentSummary,
  IntelligentComparisonResult,
} from "@/types/intelligent";
import type { AssistantMessage } from "@/types/assistant";
import type {
  TranslationDirection,
  TranslationRecord,
  TranslationResult,
  TranslationSourceFile,
} from "@/types/translation";
import type { InvoiceData, InvoiceRecord, InvoiceStatus } from "@/types/invoice";
import type { DocumentSummary } from "@/types/summary";
import type { DocumentFieldsResult, FieldValueInput, InvoiceFillResult } from "@/types/invoice-fill";

export class ApiClientError extends Error {
  status: number;
  code: string;
  details?: unknown;
  constructor(message: string, status: number, code: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
  });

  const body = await res.json().catch(() => null);

  if (!res.ok || !body?.success) {
    const message = body?.error?.message ?? `Request failed with status ${res.status}`;
    throw new ApiClientError(message, res.status, body?.error?.code ?? "UNKNOWN", body?.error?.details);
  }

  return body.data as T;
}

// ── /api/upload ──
export interface UploadResponse {
  documentId: string;
  kind: DocumentKind;
  fileUrl: string;
  fileName: string;
  fileType: "pdf" | "image" | "excel";
  status: string;
}

export function registerUpload(payload: {
  kind: DocumentKind;
  fileUrl: string;
  fileName: string;
  fileSize: number;
  mimeType: string;
}) {
  return request<UploadResponse>("/api/upload", { method: "POST", body: JSON.stringify(payload) });
}

// ── /api/extract ──
export interface ExtractResponse {
  documentId: string;
  status: string;
  extractedData: ExtractedDocumentData;
  extractionConfidence: number;
}

export function extractDocument(documentId: string) {
  return request<ExtractResponse>("/api/extract", { method: "POST", body: JSON.stringify({ documentId }) });
}

// ── /api/compare ──
export interface CompareResponse {
  comparisonId: string;
  mode: ComparisonMode;
  score: ComparisonScore;
  financials: { totalExpected: number; totalInvoiced: number; netVariance: number; potentialSavings: number };
  fieldDiffs: FieldDiff[];
  lineItemDiffs: LineItemDiff[];
  missingItems: unknown[];
  extraItems: unknown[];
}

export function runCompare(payload: {
  mode: ComparisonMode;
  documentIds: string[];
  presetUsed: string;
  toleranceRules?: ToleranceRuleInput[];
}) {
  return request<CompareResponse>("/api/compare", { method: "POST", body: JSON.stringify(payload) });
}

// ── /api/comparison/:id ──
export interface ComparisonDetailResponse extends CompareResponse {
  _id: string;
  documentIds: string[];
  documentKinds: DocumentKind[];
  documents: {
    _id: string;
    kind: DocumentKind;
    fileName: string;
    fileUrl: string;
    extractedData: ExtractedDocumentData | null;
    extractionConfidence: number | null;
    aiSummary: string | null;
  }[];
  presetUsed: string;
  toleranceRules: ToleranceRuleInput[];
  aiSummary: string | null;
  aiRecommendation: { decision: "Approve" | "Hold" | "Reject"; reason: string } | null;
  chatHistory: ChatMessageRecord[];
  createdAt: string;
  createdBy: string;
}

export function getComparison(id: string) {
  return request<ComparisonDetailResponse>(`/api/comparison/${id}`);
}

// ── /api/document/:id/summary ──
export function summarizeDocument(documentId: string, refresh = false) {
  return request<{ documentId: string; aiSummary: string }>(
    `/api/document/${encodeURIComponent(documentId)}/summary${refresh ? "?refresh=1" : ""}`,
    { method: "POST" }
  );
}

// ── /api/summary ──
export function generateSummary(comparisonId: string) {
  return request<{ comparisonId: string; aiSummary: string }>("/api/summary", {
    method: "POST",
    body: JSON.stringify({ comparisonId }),
  });
}

// ── /api/recommendation ──
export function generateRecommendation(comparisonId: string) {
  return request<{
    comparisonId: string;
    aiRecommendation: { decision: "Approve" | "Hold" | "Reject"; reason: string };
  }>("/api/recommendation", { method: "POST", body: JSON.stringify({ comparisonId }) });
}

// ── /api/chat ──
export function sendChatMessage(comparisonId: string, message: string) {
  return request<{ comparisonId: string; message: ChatMessageRecord; chatHistory: ChatMessageRecord[] }>(
    "/api/chat",
    { method: "POST", body: JSON.stringify({ comparisonId, message }) }
  );
}

// ── /api/export ──
export async function exportComparisonPdf(comparisonId: string): Promise<Blob> {
  const res = await fetch("/api/export", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ comparisonId }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new ApiClientError(
      body?.error?.message ?? "Export failed",
      res.status,
      body?.error?.code ?? "EXPORT_FAILED"
    );
  }
  return res.blob();
}

// ── /api/intelligent-compare ──
export interface IntelligentComparisonResponse {
  id: string;
  files: IntelligentSourceFile[];
  documentSummaries: IntelligentDocumentSummary[];
  comparison: IntelligentComparisonResult;
}

export interface IntelligentComparisonDetail {
  _id: string;
  files: IntelligentSourceFile[];
  documentSummaries: IntelligentDocumentSummary[];
  comparison: IntelligentComparisonResult;
  createdBy: string;
  createdAt: string;
}

export function runIntelligentCompare(payload: {
  files: { fileUrl: string; fileName: string; fileSize: number; mimeType: string }[];
}) {
  return request<IntelligentComparisonResponse>("/api/intelligent-compare", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function getIntelligentComparison(id: string) {
  return request<IntelligentComparisonDetail>(
    `/api/intelligent-comparison/${encodeURIComponent(id)}`
  );
}

// ── /api/summarize ──
export function summarizeFiles(
  files: { fileUrl: string; fileName: string; fileSize: number; mimeType: string }[]
) {
  return request<{ documents: DocumentSummary[] }>("/api/summarize", {
    method: "POST",
    body: JSON.stringify({ files }),
  });
}

// ── /api/summarize-pdf ──
export async function renderSummaryPdf(documents: DocumentSummary[]): Promise<Blob> {
  const res = await fetch("/api/summarize-pdf", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ documents }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new ApiClientError(
      body?.error?.message ?? "Could not generate the summary PDF",
      res.status,
      body?.error?.code ?? "SUMMARY_PDF_FAILED",
      body?.error?.details
    );
  }
  return res.blob();
}

// ── /api/document-fields ──
export function detectDocumentFields(payload: {
  file: { fileUrl: string; fileName: string; fileSize: number; mimeType: string };
}) {
  return request<DocumentFieldsResult>("/api/document-fields", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

// ── /api/invoice-fill ──
export function fillInvoiceDocument(payload: {
  file: { fileUrl: string; fileName: string; fileSize: number; mimeType: string };
  fields: FieldValueInput[];
  notes?: string;
}) {
  return request<InvoiceFillResult>("/api/invoice-fill", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

// ── /api/document-fill-pdf ──
export async function renderFilledDocumentPdf(payload: {
  documentType: string;
  content: string;
}): Promise<Blob> {
  const res = await fetch("/api/document-fill-pdf", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new ApiClientError(
      body?.error?.message ?? "Could not generate the PDF",
      res.status,
      body?.error?.code ?? "DOCUMENT_FILL_PDF_FAILED",
      body?.error?.details
    );
  }
  return res.blob();
}

// ── /api/translate ──
export interface TranslateResponse {
  id: string | null;
  file: TranslationSourceFile;
  direction: TranslationDirection;
  result: TranslationResult;
}

export function getTranslationDefaults() {
  return request<{ defaultModel: string }>("/api/translate/models");
}

export function translateDocumentFile(payload: {
  direction: TranslationDirection;
  model?: string;
  file: { fileUrl: string; fileName: string; fileSize: number; mimeType: string };
}) {
  return request<TranslateResponse>("/api/translate", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

// ── /api/translate-pdf ──
export async function renderTranslationPdf(payload: {
  fileName: string;
  direction: TranslationDirection;
  sourceText: string;
  translatedText: string;
  confidence: number;
  notes?: string[];
}): Promise<Blob> {
  const res = await fetch("/api/translate-pdf", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new ApiClientError(
      body?.error?.message ?? "Could not generate the translation PDF",
      res.status,
      body?.error?.code ?? "TRANSLATION_PDF_FAILED",
      body?.error?.details
    );
  }
  return res.blob();
}

export function getTranslations(limit = 10) {
  return request<{ translations: TranslationRecord[] }>(`/api/translate?limit=${limit}`);
}

export function getTranslation(id: string) {
  return request<TranslateResponse>(`/api/translate/${encodeURIComponent(id)}`);
}

// ── /api/invoices ──
export function getInvoices(limit = 25) {
  return request<{ invoices: InvoiceRecord[] }>(`/api/invoices?limit=${limit}`);
}

export function getInvoice(id: string) {
  return request<InvoiceRecord>(`/api/invoices/${encodeURIComponent(id)}`);
}

export function createInvoice(payload: { data: InvoiceData; status: InvoiceStatus }) {
  return request<InvoiceRecord>("/api/invoices", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateInvoice(id: string, payload: { data: InvoiceData; status: InvoiceStatus }) {
  return request<InvoiceRecord>(`/api/invoices/${encodeURIComponent(id)}`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export function deleteInvoice(id: string) {
  return request<{ id: string }>(`/api/invoices/${encodeURIComponent(id)}`, { method: "DELETE" });
}

// ── /api/invoice-pdf ──
export async function renderInvoicePdf(data: InvoiceData): Promise<Blob> {
  const res = await fetch("/api/invoice-pdf", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ data }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new ApiClientError(
      body?.error?.message ?? "Could not generate the invoice PDF",
      res.status,
      body?.error?.code ?? "INVOICE_PDF_FAILED",
      body?.error?.details
    );
  }
  return res.blob();
}

// ── /api/assistant ──
export function getAssistantConversation() {
  return request<{ messages: AssistantMessage[]; updatedAt: string | null }>("/api/assistant");
}

export function sendAssistantMessage(message: string, section?: string) {
  return request<{ message: AssistantMessage; messages: AssistantMessage[] }>("/api/assistant", {
    method: "POST",
    body: JSON.stringify({ message, section }),
  });
}

export function clearAssistantConversation() {
  return request<{ cleared: true }>("/api/assistant", { method: "DELETE" });
}

// ── /api/history ──
export interface HistoryResponse {
  auditEntries: {
    id: string;
    action: string;
    documentName: string;
    user: string;
    timestamp: string;
    status: "completed" | "warning" | "pending";
    details: string;
    relatedComparisonId: string | null;
    relatedIntelligentComparisonId: string | null;
    relatedTranslationId: string | null;
  }[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
  comparisons: { id: string; mode: ComparisonMode; status: string; matchScore: number; createdAt: string }[];
  vendors: { name: string; accuracy: number; totalDocs: number; discrepancies: number; status: string }[];
  stats: { totalComparisons: number; matched: number; partial: number; failed: number; avgMatchScore: number };
}

export function getHistory(params: { page?: number; limit?: number; status?: string } = {}) {
  const search = new URLSearchParams();
  if (params.page) search.set("page", String(params.page));
  if (params.limit) search.set("limit", String(params.limit));
  if (params.status) search.set("status", params.status);
  return request<HistoryResponse>(`/api/history?${search.toString()}`);
}

// ── /api/tolerance-rules ──
export interface ToleranceRuleDto extends ToleranceRuleInput {
  id: string;
}

export function getToleranceRules() {
  return request<{ rules: ToleranceRuleDto[] }>("/api/tolerance-rules");
}

export function updateToleranceRules(rules: ToleranceRuleDto[]) {
  return request<{ rules: ToleranceRuleDto[] }>("/api/tolerance-rules", {
    method: "PUT",
    body: JSON.stringify({ rules }),
  });
}

export function createToleranceRule(rule: ToleranceRuleInput) {
  return request<{ rule: ToleranceRuleDto }>("/api/tolerance-rules", {
    method: "POST",
    body: JSON.stringify(rule),
  });
}

export function deleteToleranceRule(id: string) {
  return request<{ id: string }>(`/api/tolerance-rules?id=${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

// ── /api/auth ──
// [ADMIN-APPROVAL] The `{ pendingApproval: true }` branch of this return type
// only exists for that feature — narrow this back to plain `SessionUser` if
// it's retired.
export function signup(payload: { name: string; email: string; password: string }) {
  return request<SessionUser | { pendingApproval: true }>("/api/auth/signup", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function login(payload: { email: string; password: string }) {
  return request<SessionUser>("/api/auth/login", { method: "POST", body: JSON.stringify(payload) });
}

export function logout() {
  return request<{ signedOut: true }>("/api/auth/logout", { method: "POST" });
}

export function getCurrentUser() {
  return request<UserRecord>("/api/auth/me");
}

export function updateProfile(payload: { name?: string; phone?: string | null; organization?: string | null; department?: string | null }) {
  return request<UserRecord>("/api/auth/profile", { method: "PATCH", body: JSON.stringify(payload) });
}

export function changePassword(payload: { currentPassword: string; newPassword: string }) {
  return request<{ updated: true }>("/api/auth/change-password", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

// ── Admin: audit log + comparison management ──
export function deleteAuditEntry(id: string) {
  return request<{ id: string }>(`/api/audit/${encodeURIComponent(id)}`, { method: "DELETE" });
}

export function clearAuditLog() {
  return request<{ deletedCount: number }>("/api/audit", { method: "DELETE" });
}

export function deleteComparison(id: string) {
  return request<{ id: string; deletedDocuments: number }>(
    `/api/comparison/${encodeURIComponent(id)}`,
    { method: "DELETE" }
  );
}

// ── /api/admin/users ──
export interface AdminUserDto {
  id: string;
  name: string;
  email: string;
  role: "admin" | "user";
  active: boolean;
  createdAt: string;
  lastLoginAt: string | null;
  lastActivityAt: string | null;
  actionCount: number;
  loginCount: number;
}

export interface AdminUserActivity {
  breakdown: { action: string; count: number }[];
  activity: {
    id: string;
    action: string;
    documentName: string;
    status: "completed" | "warning" | "pending";
    details: string;
    createdAt: string;
  }[];
}

export function getAdminUsers() {
  return request<{ users: AdminUserDto[]; seatLimit: number | null }>("/api/admin/users");
}

export function getAdminUserActivity(id: string) {
  return request<AdminUserActivity>(`/api/admin/users/${encodeURIComponent(id)}`);
}

export function createAdminUser(input: { name: string; email: string; password: string; role: "admin" | "user" }) {
  return request<{ id: string }>("/api/admin/users", { method: "POST", body: JSON.stringify(input) });
}

export function updateAdminUser(
  id: string,
  patch: { name?: string; role?: "admin" | "user"; active?: boolean; newPassword?: string }
) {
  return request<{ id: string; changed: string[] }>(`/api/admin/users/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(patch),
  });
}

export function removeAdminUser(id: string) {
  return request<{ id: string; removed: true }>(`/api/admin/users/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}
