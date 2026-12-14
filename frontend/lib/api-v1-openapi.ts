import { DEFAULT_PER_DAY, DEFAULT_PER_MINUTE } from "./api-keys";
import { DISCLAIMER } from "./api-v1";

// The OpenAPI 3.1 description of API v1, served at /api/v1/openapi.json and rendered at /api/v1/docs.

const ticker = { name: "ticker", in: "path", required: true, description: "US ticker, e.g. NVDA. Must be a covered company (see /companies).", schema: { type: "string", pattern: "^[A-Za-z][A-Za-z0-9.^=-]{0,11}$" } };

const envelope = (description: string) => ({
  description,
  content: { "application/json": { schema: { $ref: "#/components/schemas/Envelope" } } },
});

const errors = {
  "400": { $ref: "#/components/responses/Error" },
  "401": { $ref: "#/components/responses/Error" },
  "429": { $ref: "#/components/responses/Error" },
  "502": { $ref: "#/components/responses/Error" },
  "503": { $ref: "#/components/responses/Error" },
};

const op = (summary: string, description: string, extra: Record<string, unknown> = {}) => ({
  get: { summary, description, security: [{ bearer: [] }], responses: { "200": envelope(summary), ...errors }, ...extra },
});

export function openApiDocument(origin: string) {
  return {
    openapi: "3.1.0",
    info: {
      title: "CHAINSTOX API",
      version: "1.0.0",
      description: `Read-only access to CHAINSTOX research: company judgment cards, intrinsic valuations, research-note figures, the macro dashboard, the market story and the track record. Companies are those already covered on the site. Each key allows ${DEFAULT_PER_MINUTE} requests a minute and ${DEFAULT_PER_DAY} a day unless agreed otherwise. Keep the key on your server; do not put it in browser code. ${DISCLAIMER}`,
    },
    servers: [{ url: `${origin}/api/v1` }],
    components: {
      securitySchemes: { bearer: { type: "http", scheme: "bearer", description: "Your API key: Authorization: Bearer cx_... (X-API-Key also works)." } },
      schemas: {
        Envelope: {
          type: "object",
          required: ["api_version", "disclaimer", "data"],
          properties: {
            api_version: { type: "string", const: "v1" },
            as_of: { type: ["string", "null"], description: "Date or time of the underlying data, when known." },
            source: { type: ["string", "null"], description: "Where the answer came from (saved card, cache, snapshot)." },
            disclaimer: { type: "string" },
            data: { description: "The answer; shape per endpoint." },
          },
        },
        Error: {
          type: "object",
          properties: { api_version: { type: "string" }, error: { type: "object", properties: { code: { type: "string", enum: ["MISSING_KEY", "INVALID_KEY", "RATE_LIMIT", "DAILY_LIMIT", "INVALID_TICKER", "INVALID_QUERY", "NOT_COVERED", "SAVED_DATA_UNAVAILABLE", "BUSY", "UPSTREAM_ERROR", "NOT_FOUND"] }, message: { type: "string" } } } },
        },
      },
      responses: { Error: { description: "Error. Rate-limited answers carry Retry-After.", content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } } },
    },
    paths: {
      "/companies": op("Covered companies", "Tickers with saved research: the companies the /companies/{ticker}/* routes answer for."),
      "/search": op("Search tickers", "Ticker and name lookup over the SEC company list (any US-listed company, covered or not).", { parameters: [{ name: "q", in: "query", required: true, schema: { type: "string", maxLength: 40 } }] }),
      "/companies/{ticker}/verdict": op("Judgment card", "The saved judgment card: valuation, fundamentals, expectations, macro, flow and crowding axes with evidence.", { parameters: [ticker] }),
      "/companies/{ticker}/valuation": op("Intrinsic valuation", "The saved valuation on the default assumptions: scenarios, reverse DCF, assumptions and data quality. Rebuilt by the daily refresh; 503 SAVED_DATA_UNAVAILABLE until one has been saved.", { parameters: [ticker] }),
      "/companies/{ticker}/report": op("Research-note figures", "The figures behind the downloadable research note (same data as the PDF), without the price chart.", { parameters: [ticker] }),
      "/macro": op("Macro dashboard", "The market dashboard and world macro view from the latest daily snapshot."),
      "/markets/story": op("Market story", "The market story, S&P 500 profit breakdown and scenarios, as saved by the daily refresh; 503 SAVED_DATA_UNAVAILABLE until one has been saved."),
      "/track-record": op("Track record", "How past readings did: live record, signal tests, exposures and scenario checks."),
    },
  };
}
