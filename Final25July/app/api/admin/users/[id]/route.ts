import { connectToDatabase } from "@/lib/db/mongodb";
import { UserModel } from "@/lib/models/User";
import { AuditLogModel, logAudit } from "@/lib/models/AuditLog";
import { apiSuccess } from "@/lib/api-utils/response";
import { ApiError, withErrorHandling } from "@/lib/api-utils/errors";
import { adminUpdateUserSchema } from "@/lib/api-utils/validation";
import { hashPassword } from "@/lib/auth/password";
import { requireAdmin } from "@/lib/auth/require-admin";

type Ctx = { params: Promise<{ id: string }> };

// A user's recent activity (audit entries attributed to them).
export const GET = withErrorHandling(async (_req: Request, context: Ctx) => {
  await requireAdmin();
  const { id } = await context.params;
  await connectToDatabase();

  const user = await UserModel.findById(id);
  if (!user) throw ApiError.notFound(`User ${id} not found.`);

  const [entries, byAction] = await Promise.all([
    AuditLogModel.find({ user: user.email }).sort({ createdAt: -1 }).limit(50),
    AuditLogModel.aggregate<{ _id: string; count: number }>([
      { $match: { user: user.email } },
      { $group: { _id: "$action", count: { $sum: 1 } } },
      { $sort: { count: -1 } },
    ]),
  ]);

  return apiSuccess({
    breakdown: byAction.map((a) => ({ action: a._id, count: a.count })),
    activity: entries.map((e) => ({
      id: e._id.toString(),
      action: e.action,
      documentName: e.documentName,
      status: e.status,
      details: e.details,
      createdAt: e.createdAt.toISOString(),
    })),
  });
});

// Edit name / role, enable or disable, reset password.
export const PATCH = withErrorHandling(async (req: Request, context: Ctx) => {
  const admin = await requireAdmin();
  const { id } = await context.params;
  const body = adminUpdateUserSchema.parse(await req.json());
  await connectToDatabase();

  const user = await UserModel.findById(id);
  if (!user) throw ApiError.notFound(`User ${id} not found.`);

  const isSelf = user._id.toString() === admin.id;
  if (isSelf && (body.active === false || body.role === "user")) {
    throw ApiError.badRequest("You can't disable or demote your own account.");
  }

  const changes: string[] = [];
  if (body.name !== undefined && body.name !== user.name) {
    user.name = body.name;
    changes.push("name");
  }
  if (body.role !== undefined && body.role !== user.role) {
    user.role = body.role;
    changes.push(`role → ${body.role}`);
  }
  if (body.active !== undefined && body.active !== user.approved) {
    if (body.active) {
      const seatLimit = Number(process.env.MAX_APPROVED_USERS ?? Infinity);
      if ((await UserModel.countDocuments({ approved: true })) >= seatLimit) {
        throw ApiError.conflict(`Seat limit reached (${seatLimit}).`);
      }
    }
    user.approved = body.active;
    changes.push(body.active ? "enabled" : "disabled");
  }
  if (body.newPassword) {
    user.passwordHash = await hashPassword(body.newPassword);
    changes.push("password reset");
  }

  if (changes.length) {
    await user.save();
    await logAudit({
      action: "User Updated",
      documentName: user.email,
      user: admin.email,
      status: "completed",
      details: `Updated ${user.email}: ${changes.join(", ")}.`,
    });
  }

  return apiSuccess({ id, changed: changes });
});

export const DELETE = withErrorHandling(async (_req: Request, context: Ctx) => {
  const admin = await requireAdmin();
  const { id } = await context.params;
  await connectToDatabase();

  const user = await UserModel.findById(id);
  if (!user) throw ApiError.notFound(`User ${id} not found.`);
  if (user._id.toString() === admin.id) {
    throw ApiError.badRequest("You can't remove your own account.");
  }

  await user.deleteOne();
  await logAudit({
    action: "User Removed",
    documentName: user.email,
    user: admin.email,
    status: "warning",
    details: `Account ${user.email} was removed.`,
  });

  return apiSuccess({ id, removed: true });
});
