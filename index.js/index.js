
const CONFIG = {
  capital: 10,
  tradeAmount: 5,
  feePerSide: 0.004,
  slippagePerSide: 0.001,
  minimumNetProfit: 0.0015,
  intervalMs: 10000
};

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function getCoinbase() {
  const response = await fetch(
    "https://api.exchange.coinbase.com/products/BTC-USD/ticker"
  );

  if (!response.ok) throw new Error("Coinbase HTTP " + response.status);

  const data = await response.json();

  return {
    exchange: "Coinbase",
    bid: Number(data.bid),
    ask: Number(data.ask)
  };
}

async function getKraken() {
  const response = await fetch(
    "https://api.kraken.com/0/public/Ticker?pair=XBTUSD"
  );

  if (!response.ok) throw new Error("Kraken HTTP " + response.status);

  const data = await response.json();

  if (data.error?.length) {
    throw new Error(data.error.join(", "));
  }

  const ticker = Object.values(data.result)[0];

  return {
    exchange: "Kraken",
    bid: Number(ticker.b[0]),
    ask: Number(ticker.a[0])
  };
}

function analyze(a, b) {
  const opportunities = [
    { buy: a, sell: b },
    { buy: b, sell: a }
  ];

  for (const op of opportunities) {
    const buyPrice = op.buy.ask;
    const sellPrice = op.sell.bid;

    const grossSpread = (sellPrice - buyPrice) / buyPrice;

    const totalCosts =
      CONFIG.feePerSide * 2 +
      CONFIG.slippagePerSide * 2;

    const netSpread = grossSpread - totalCosts;

    const quantity = CONFIG.tradeAmount / buyPrice;
    const estimatedProfit =
      (sellPrice - buyPrice) * quantity -
      CONFIG.tradeAmount * totalCosts;

    if (netSpread >= CONFIG.minimumNetProfit) {
      return {
        buy: op.buy.exchange,
        sell: op.sell.exchange,
        buyPrice,
        sellPrice,
        grossSpread,
        netSpread,
        estimatedProfit
      };
    }
  }

  return null;
}

async function scan() {
  try {
    const [coinbase, kraken] = await Promise.all([
      getCoinbase(),
      getKraken()
    ]);

    console.log("\n========== ARBITRAGEBOT USD ==========");
    console.log("Horário:", new Date().toISOString());

    console.log(
      `Coinbase: compra $${coinbase.ask} | venda $${coinbase.bid}`
    );

    console.log(
      `Kraken: compra $${kraken.ask} | venda $${kraken.bid}`
    );

    const opportunity = analyze(coinbase, kraken);

    if (opportunity) {
      console.log("OPORTUNIDADE DETECTADA!");
      console.log("Comprar em:", opportunity.buy);
      console.log("Vender em:", opportunity.sell);
      console.log("Spread bruto:", (opportunity.grossSpread * 100).toFixed(3) + "%");
      console.log("Spread líquido estimado:", (opportunity.netSpread * 100).toFixed(3) + "%");
      console.log("Lucro estimado:", "$" + opportunity.estimatedProfit.toFixed(4));
    } else {
      console.log("Nenhuma oportunidade líquida encontrada.");
    }

    console.log("Modo: SIMULAÇÃO - nenhuma ordem será enviada.");

  } catch (error) {
    console.log("Erro na consulta:", error.message);
  }
}

async function main() {
  console.log("==================================");
  console.log("       ARBITRAGEBOT USD");
  console.log("==================================");
  console.log("Capital virtual: $" + CONFIG.capital);
  console.log("Valor por simulação: $" + CONFIG.tradeAmount);
  console.log("Modo: SIMULAÇÃO");
  console.log("Iniciando monitoramento...");

  while (true) {
    await scan();
    await sleep(CONFIG.intervalMs);
  }
}

main();
