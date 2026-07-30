import { NextRequest, NextResponse } from "next/server";
import { requireUserApi } from "@/lib/authGuard";
import { queryLeads, type LeadsListFilters } from "@/lib/leadsQuery";
import { pool } from "@/lib/db";
import { businessSectorLabels, financingTypeLabels, label } from "@/lib/labels";

// Lives under /api, not /admin/leads/export: proxy.ts's optimistic
// "/admin/*" auth check would otherwise redirect an unauthenticated request
// here (HTTP 307 + HTML) instead of a clean JSON 401 — confirmed via curl.
// Spec §9.5: export honors the CURRENT filter, not the whole table.
export async function GET(request: NextRequest) {
  const auth = await requireUserApi();
  if ("error" in auth) return auth.error;
  const { user } = auth;
  const sp = request.nextUrl.searchParams;

  const filters: LeadsListFilters = {
    q: sp.get("q") ?? undefined,
    statusKey: sp.get("status") ?? undefined,
    sector: sp.get("sector") ?? undefined,
    agentId: sp.get("agent") ?? undefined,
    risk: sp.get("risk") ?? undefined,
    dateFrom: sp.get("from") ?? undefined,
    dateTo: sp.get("to") ?? undefined,
    amountMin: sp.get("amountMin") ? Number(sp.get("amountMin")) : undefined,
    amountMax: sp.get("amountMax") ? Number(sp.get("amountMax")) : undefined,
    pageSize: 100000,
    page: 1,
  };

  const { rows } = await queryLeads(filters);

  const headers = [
    "תאריך קבלה",
    "שם חברה",
    "ח.פ.",
    "איש קשר",
    "טלפון",
    "תחום",
    "סוג מימון",
    "סכום מבוקש",
    "סיכון D&B",
    "סטטוס",
    "נציג מטפל",
  ];

  const csvRows = rows.map((r) =>
    [
      r.created_at.toISOString(),
      r.company_name,
      r.registration_number,
      r.contact_full_name,
      r.contact_phone,
      label(businessSectorLabels, r.business_sector),
      label(financingTypeLabels, r.financing_type),
      String(r.requested_amount), // plain number, no formatting — spreadsheet-sortable/summable
      r.risk_indicator ?? "",
      r.status_label,
      r.assigned_agent_name ?? "",
    ]
      .map(csvEscape)
      .join(",")
  );

  const csv = "﻿" + [headers.map(csvEscape).join(","), ...csvRows].join("\r\n");

  await pool.query(`insert into activity_log (lead_id, user_id, event_type, metadata) values (null, $1, 'export', $2)`, [
    user.id,
    JSON.stringify({ row_count: rows.length, filters }),
  ]);

  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="leads-export-${Date.now()}.csv"`,
    },
  });
}

function csvEscape(value: string): string {
  if (/[",\n]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}
