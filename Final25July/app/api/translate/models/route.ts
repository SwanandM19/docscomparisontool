import { apiSuccess } from "@/lib/api-utils/response";
import { ApiError, withErrorHandling } from "@/lib/api-utils/errors";
import { getCurrentUser } from "@/lib/auth/current-user";
import { DEFAULT_TRANSLATION_MODEL } from "@/lib/ai/translation";

/** The model the server uses when the translation screen doesn't pick one. */
export const GET = withErrorHandling(async () => {
  const session = await getCurrentUser();
  if (!session) throw ApiError.unauthorized();

  return apiSuccess({ defaultModel: DEFAULT_TRANSLATION_MODEL });
});
