import { connectToDatabase } from "@/lib/db/mongodb";
import { UserModel } from "@/lib/models/User";
import { AuditLogModel, logAudit } from "@/lib/models/AuditLog";
import { apiSuccess } from "@/lib/api-utils/response";
import { ApiError, withErrorHandling } from "@/lib/api-utils/errors";
import { adminCreateUserSchema } from "@/lib/api-utils/validation";
import { hashPassword } from "@/lib/auth/password";
import { requireAdmin } from "@/lib/auth/require-admin";

// Lists every user with usage stats derived from the audit log.
export const GET = withErrorHandling(async () => {
  await requireAdmin();
  await connectToDatabase();

  const users = await UserModel.find({}).sort({ createdAt: 1 });

  // Usage per user: total events (excluding logins), last activity, login count.
  const usage = await AuditLogModel.aggregate<{
    _id: string;
    total: number;
    logins: number;
    lastActivityAt: Date;
  }>([
    {
      $group: {
        _id: "$user",
        total: { $sum: { $cond: [{ $eq: ["$action", "User Login"] }, 0, 1] } },
        logins: { $sum: { $cond: [{ $eq: ["$action", "User Login"] }, 1, 0] } },
        lastActivityAt: { $max: "$createdAt" },
      },
    },
  ]);
  const byEmail = new Map(usage.map((u) => [String(u._id).toLowerCase(), u]));

  const seatLimit = Number(process.env.MAX_APPROVED_USERS ?? 0) || null;

  return apiSuccess({
    seatLimit,
    users: users.map((u) => {
      const s = byEmail.get(u.email);
      return {
        id: u._id.toString(),
        name: u.name,
        email: u.email,
        role: u.role,
        active: u.approved,
        createdAt: u.createdAt.toISOString(),
        lastLoginAt: u.lastLoginAt ? u.lastLoginAt.toISOString() : null,
        lastActivityAt: s ? s.lastActivityAt.toISOString() : null,
        actionCount: s?.total ?? 0,
        loginCount: s?.logins ?? 0,
      };
    }),
  });
});

// Creates a user directly (already active).
export const POST = withErrorHandling(async (req: Request) => {
  const admin = await requireAdmin();
  const body = adminCreateUserSchema.parse(await req.json());
  await connectToDatabase();

  if (await UserModel.findOne({ email: body.email })) {
    throw ApiError.conflict("An account with that email already exists.");
  }
  const seatLimit = Number(process.env.MAX_APPROVED_USERS ?? Infinity);
  if ((await UserModel.countDocuments({ approved: true })) >= seatLimit) {
    throw ApiError.conflict(`Seat limit reached (${seatLimit}).`);
  }

  const user = await UserModel.create({
    email: body.email,
    name: body.name,
    passwordHash: await hashPassword(body.password),
    role: body.role,
    approved: true,
  });

  await logAudit({
    action: "User Added",
    documentName: user.email,
    user: admin.email,
    status: "completed",
    details: `Admin created ${user.role} account ${user.email}.`,
  });

  return apiSuccess({ id: user._id.toString() }, 201);
});
