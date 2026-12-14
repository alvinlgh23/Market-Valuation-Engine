-- CHAINSTOX on-chain facts: one row per COMPLETED UTC day, last 400 days, raw measurements only.
-- Paste this into a new Dune query (DuneSQL), save it, copy the query id into CHAINSTOX_DUNE_QUERY_ID.
-- engine/onchain.py does every ratio, average and range itself; nothing here is scaled, scored or smoothed.
-- A day with no data in a source is left NULL on purpose. It is never turned into 0 (0 would look like data).
--
-- Columns
--   day                     UTC calendar day (today's unfinished day is excluded)
--   fees_btc                total transaction fees paid in the day's blocks, in BTC          (bitcoin.blocks.total_fees)
--   miner_revenue_btc       block subsidy plus fees, in BTC                                  (bitcoin.blocks.total_reward)
--   btc_price_usd           average of the day's BTC price in USD                            (prices.day, native bitcoin only)
--   spent_btc               BTC spent that day by ordinary transactions (coinbase excluded)  (bitcoin.inputs.value)
--   spent_btc_old           the part of spent_btc whose coins were last moved 22,320 or more blocks earlier
--                           (about 155 days, the usual long-term-holder line)
--   eth_cex_stable_net_usd  USD stablecoins flowing INTO minus OUT OF centralised exchanges on Ethereum only
--                           (cex.flows; stablecoins USDT, USDC, DAI, FDUSD, PYUSD, USDe). Not bitcoin, not all chains.
--   eth_cex_other_net_usd   the same net flow for every other Ethereum token

WITH blocks AS (
    SELECT
        CAST(DATE_TRUNC('day', time) AS date) AS day,
        SUM(total_fees) AS fees_btc,
        SUM(total_reward) AS miner_revenue_btc
    FROM bitcoin.blocks
    WHERE time >= CAST(CURRENT_DATE AS timestamp) - INTERVAL '400' day
      AND time < CAST(CURRENT_DATE AS timestamp)
    GROUP BY 1
),

price AS (
    SELECT
        CAST(DATE_TRUNC('day', p.timestamp) AS date) AS day,
        AVG(p.price) AS btc_price_usd
    FROM prices.day AS p
    -- native Bitcoin only: other chains list assets with the symbol BTC too, and averaging them in skews the price
    JOIN dune.blockchains AS chain
      ON chain.name = 'bitcoin'
     AND p.blockchain = chain.name
     AND p.contract_address = chain.token_address
    WHERE p.timestamp >= CAST(CURRENT_DATE AS timestamp) - INTERVAL '400' day
    GROUP BY 1
),

spent AS (
    SELECT
        CAST(DATE_TRUNC('day', block_time) AS date) AS day,
        SUM(value) AS spent_btc,
        SUM(CASE WHEN block_height - spent_block_height >= 22320 THEN value ELSE 0 END) AS spent_btc_old
    FROM bitcoin.inputs
    WHERE block_time >= CAST(CURRENT_DATE AS timestamp) - INTERVAL '400' day
      AND block_time < CAST(CURRENT_DATE AS timestamp)
      AND is_coinbase = FALSE
      AND value > 0
      AND spent_block_height IS NOT NULL
    GROUP BY 1
),

flows AS (
    SELECT
        CAST(DATE_TRUNC('day', block_time) AS date) AS day,
        SUM(CASE WHEN token_symbol IN ('USDT', 'USDC', 'DAI', 'FDUSD', 'PYUSD', 'USDe')
                 THEN CASE LOWER(flow_type) WHEN 'inflow' THEN amount_usd WHEN 'outflow' THEN -amount_usd END
            END) AS eth_cex_stable_net_usd,
        SUM(CASE WHEN token_symbol NOT IN ('USDT', 'USDC', 'DAI', 'FDUSD', 'PYUSD', 'USDe')
                 THEN CASE LOWER(flow_type) WHEN 'inflow' THEN amount_usd WHEN 'outflow' THEN -amount_usd END
            END) AS eth_cex_other_net_usd
    FROM cex.flows
    WHERE blockchain = 'ethereum'
      AND block_time >= CAST(CURRENT_DATE AS timestamp) - INTERVAL '400' day
      AND block_time < CAST(CURRENT_DATE AS timestamp)
      AND amount_usd IS NOT NULL
    GROUP BY 1
)

SELECT
    blocks.day,
    blocks.fees_btc,
    blocks.miner_revenue_btc,
    price.btc_price_usd,
    spent.spent_btc,
    spent.spent_btc_old,
    flows.eth_cex_stable_net_usd,
    flows.eth_cex_other_net_usd
FROM blocks
LEFT JOIN price ON price.day = blocks.day
LEFT JOIN spent ON spent.day = blocks.day
LEFT JOIN flows ON flows.day = blocks.day
WHERE blocks.day < CURRENT_DATE
ORDER BY blocks.day DESC
