
const CONFIG = {
  capitalUSDT: 10,
  tradeAmountUSDT: 300,

  // Estimativas conservadoras: ajustar à taxa real da conta
  feePerTrade: 0.001,
  slippagePerTrade: 0.0005,

  // Lucro líquido mínimo de 0,15%
  minimumNetProfitPct: 0.0015,

  intervalMs: 10000,
  metadataRefreshMs: 6 * 60 * 60 * 1000,

  quoteAsset: "USDT",
  apiBase: "https://data-api.binance.vision"
};

const sleep = ms =>
  new Promise(resolve => setTimeout(resolve, ms));

let markets = [];
let cycles = [];
let lastMetadataUpdate = 0;

async function api(path) {
  const response = await fetch(
    CONFIG.apiBase + path,
    { signal: AbortSignal.timeout(10000) }
  );

  if (!response.ok) {
    throw new Error("Binance HTTP " + response.status);
  }

  return response.json();
}

// Carrega os mercados disponíveis na Binance Spot
async function loadMarkets() {
  console.log("Carregando mercados Binance Spot...");

  const data = await api("/api/v3/exchangeInfo");

  markets = data.symbols
    .filter(s =>
      s.status === "TRADING" &&
      s.isSpotTradingAllowed === true
    )
    .map(s => ({
      symbol: s.symbol,
      base: s.baseAsset,
      quote: s.quoteAsset
    }));

  cycles = buildCycles(markets);
  lastMetadataUpdate = Date.now();

  console.log("Mercados disponíveis:", markets.length);
  console.log("Ciclos triangulares encontrados:", cycles.length);
}

// Monta todas as rotas de três conversões
function buildCycles(list) {
  const graph = new Map();

  function addEdge(asset, edge) {
    if (!graph.has(asset)) graph.set(asset, []);
    graph.get(asset).push(edge);
  }

  for (const market of list) {
    // USDT -> BTC: compra BTC usando USDT
    addEdge(market.quote, {
      from: market.quote,
      to: market.base,
      symbol: market.symbol,
      side: "BUY"
    });

    // BTC -> USDT: vende BTC por USDT
    addEdge(market.base, {
      from: market.base,
      to: market.quote,
      symbol: market.symbol,
      side: "SELL"
    });
  }

  const result = [];
  const start = CONFIG.quoteAsset;
  const firstEdges = graph.get(start) || [];

  for (const first of firstEdges) {
    const secondEdges = graph.get(first.to) || [];

    for (const second of secondEdges) {
      if (second.to === start || second.to === first.to) {
        continue;
      }

      const thirdEdges = graph.get(second.to) || [];

      for (const third of thirdEdges) {
        if (third.to !== start) continue;

        const symbols = [
          first.symbol,
          second.symbol,
          third.symbol
        ];

        if (new Set(symbols).size !== 3) continue;

        result.push({
          assets: [
            start,
            first.to,
            second.to,
            start
          ],
          edges: [first, second, third]
        });
      }
    }
  }

  return result;
}

// Obtém os preços de compra e venda de todos os pares
async function getPrices() {
  const data = await api("/api/v3/ticker/bookTicker");
  const prices = new Map();

  for (const item of data) {
    prices.set(item.symbol, {
      bid: Number(item.bidPrice),
      ask: Number(item.askPrice),
      bidQty: Number(item.bidQty),
      askQty: Number(item.askQty)
    });
  }

  return prices;
}

// Simula uma conversão respeitando o melhor preço disponível
function convert(amount, edge, prices) {
  const book = prices.get(edge.symbol);

  if (!book || !Number.isFinite(amount) || amount <= 0) {
    return null;
  }

  let output;

  if (edge.side === "BUY") {
    if (book.ask <= 0 || amount > book.ask * book.askQty) {
      return null;
    }

    output = amount / book.ask;
  } else {
    if (book.bid <= 0 || amount > book.bidQty) {
      return null;
    }

    output = amount * book.bid;
  }

  // Desconta comissão e margem de slippage
  output *= (1 - CONFIG.feePerTrade);
  output *= (1 - CONFIG.slippagePerTrade);

  return output;
}

// Analisa um ciclo completo
function analyzeCycle(cycle, prices) {
  let amount = CONFIG.tradeAmountUSDT;
  const initialAmount = amount;
  const steps = [];

  for (const edge of cycle.edges) {
    const before = amount;

    amount = convert(amount, edge, prices);

    if (amount === null) return null;

    steps.push({
      pair: edge.symbol,
      side: edge.side,
      input: before,
      output: amount
    });
  }

  const profit = amount - initialAmount;
  const netProfitPct = profit / initialAmount;

  return {
    route: cycle.assets.join(" → "),
    steps,
    initialAmount,
    finalAmount: amount,
    profit,
    netProfitPct
  };
}

// Procura a melhor oportunidade
async function scan() {
  try {
    if (
      Date.now() - lastMetadataUpdate >
      CONFIG.metadataRefreshMs
    ) {
      await loadMarkets();
    }

    const prices = await getPrices();
    const opportunities = [];

    for (const cycle of cycles) {
      const result = analyzeCycle(cycle, prices);

      if (
        result &&
        result.netProfitPct >= CONFIG.minimumNetProfitPct
      ) {
        opportunities.push(result);
      }
    }

    opportunities.sort(
      (a, b) => b.profit - a.profit
    );

    console.log("\n================================");
    console.log("       ARBITRAGEBOT USD");
    console.log("       BINANCE TRIANGULAR");
    console.log("================================");

    console.log("Horário:", new Date().toISOString());
    console.log("Capital virtual: $", CONFIG.capitalUSDT);
    console.log("Valor por ciclo: $", CONFIG.tradeAmountUSDT);
    console.log("Ciclos analisados:", cycles.length);

    if (opportunities.length > 0) {
      const best = opportunities[0];

      console.log("\nOPORTUNIDADE DETECTADA!");
      console.log("Rota:", best.route);

      for (let i = 0; i < best.steps.length; i++) {
        const step = best.steps[i];

        console.log(
          `${i + 1}. ${step.side} ${step.pair}` +
          ` | Entrada: ${step.input.toFixed(8)}` +
          ` | Saída: ${step.output.toFixed(8)}`
        );
      }

      console.log(
        "Valor inicial: $" +
        best.initialAmount.toFixed(6)
      );

      console.log(
        "Valor final: $" +
        best.finalAmount.toFixed(6)
      );

      console.log(
        "Lucro líquido estimado: $" +
        best.profit.toFixed(6)
      );

      console.log(
        "Retorno líquido estimado: " +
        (best.netProfitPct * 100).toFixed(4) + "%"
      );

      console.log(
        "Outras oportunidades:", opportunities.length - 1
      );
    } else {
      console.log(
        "Nenhuma oportunidade acima do limite de lucro."
      );
    }

    console.log(
      "MODO: SIMULAÇÃO. Nenhuma ordem será enviada."
    );

  } catch (error) {
    console.log("Erro na análise:", error.message);
  }
}

async function main() {
  console.log("Iniciando ArbitrageBot-USD...");
  console.log("Exchange: Binance Spot");
  console.log("Modo: SIMULAÇÃO");

  while (true) {
    await scan();
    await sleep(CONFIG.intervalMs);
  }
}

main().catch(error => {
  console.error("Erro fatal:", error);
  process.exit(1);
});
