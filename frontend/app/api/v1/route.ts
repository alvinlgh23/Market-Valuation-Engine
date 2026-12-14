import { v1 } from "../../../lib/api-v1";
import { publicOrigin } from "../../../lib/api-origin";
import { openApiDocument } from "../../../lib/api-v1-openapi";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export { options as OPTIONS } from "../../../lib/api-v1";

// GET /api/v1: what the API offers. No key needed.
export const GET = v1(async ({ request }) => {
  const origin = publicOrigin(request);
  const spec = openApiDocument(origin);
  return {
    data: {
      name: spec.info.title,
      auth: "Authorization: Bearer <your key>",
      docs: `${origin}/api/v1/docs`,
      openapi: `${origin}/api/v1/openapi.json`,
      endpoints: Object.entries(spec.paths).map(([p, v]) => ({ method: "GET", path: `/api/v1${p}`, summary: v.get.summary })),
    },
  };
}, { open: true });
