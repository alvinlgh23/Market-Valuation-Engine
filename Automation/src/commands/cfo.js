import { generateCashFlowSnapshot, generateDataStatus, generateMorningCfoBrief, generatePortfolioSnapshot, generateRiskSnapshot } from "../services/cfoMorning.js";

export async function handleCfoCommand(text, { env, context }) {
  if (text.startsWith("/morning")) { await context.loading("Building your Morning CFO Brief..."); return generateMorningCfoBrief({ env }); }
  if (text.startsWith("/portfolio")) return generatePortfolioSnapshot({ env });
  if (text.startsWith("/cashflow")) return generateCashFlowSnapshot({ env });
  if (text.startsWith("/risk")) return generateRiskSnapshot({ env });
  if (text.startsWith("/data")) return generateDataStatus({ env });
  return null;
}
