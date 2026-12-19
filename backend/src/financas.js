// Finanças: contas que se repetem, faturas de cartão e gastos.
// Nada aqui se liga a banco: tudo vem do que ele conta ou das faturas que ele manda.
import db, { atualizarConta, buscarConta, criarConta, listarContas } from "./db.js";

db.exec(`
  CREATE TABLE IF NOT EXISTS contas_fixas (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    titulo TEXT NOT NULL,
    valor REAL,                  -- vazio = muda todo mês
    dia INTEGER NOT NULL,        -- 1 a 31 (31 = último dia nos meses curtos)
    mes INTEGER,                 -- só para as anuais (1 a 12); vazio = todo mês
    categoria TEXT,
    lembrar_dias INTEGER NOT NULL DEFAULT 3,
    inicio TEXT NOT NULL,        -- YYYY-MM-DD: não cria conta antes disso
    fim TEXT,                    -- YYYY-MM-DD, se tiver data para acabar
    ativa INTEGER NOT NULL DEFAULT 1,
    criado_em TEXT DEFAULT (datetime('now'))
  );
  -- Lembra o que já foi criado: se ele apagar a conta de um mês, ela não volta.
  CREATE TABLE IF NOT EXISTS contas_fixas_geradas (
    fixa_id INTEGER NOT NULL REFERENCES contas_fixas(id) ON DELETE CASCADE,
    competencia TEXT NOT NULL,   -- YYYY-MM
    PRIMARY KEY (fixa_id, competencia)
  );
  CREATE TABLE IF NOT EXISTS faturas (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    cartao TEXT NOT NULL,
    vencimento TEXT NOT NULL,
    total REAL NOT NULL,
    conta_id INTEGER,
    criado_em TEXT DEFAULT (datetime('now')),
    UNIQUE (cartao, vencimento)
  );
  CREATE TABLE IF NOT EXISTS gastos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    fatura_id INTEGER REFERENCES faturas(id) ON DELETE CASCADE,
    data TEXT NOT NULL,
    mes TEXT NOT NULL,           -- YYYY-MM em que pesa no bolso (o do vencimento, se for de fatura)
    descricao TEXT NOT NULL,
    valor REAL NOT NULL,         -- negativo = estorno
    categoria TEXT NOT NULL DEFAULT 'Outros',
    parcela TEXT,                -- "3/10"
    criado_em TEXT DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS gastos_mes ON gastos (mes);
`);
{
  const cols = db.prepare("PRAGMA table_info(contas_pagar)").all().map((c) => c.name);
  if (!cols.includes("fixa_id")) db.exec("ALTER TABLE contas_pagar ADD COLUMN fixa_id INTEGER");
}

export const CATEGORIAS_GASTO = [
  "Mercado", "Restaurante", "Transporte", "Saúde", "Moradia", "Educação", "Lazer", "Viagem", "Compras",
  "Assinaturas", "Trabalho", "Fazenda", "Impostos e taxas", "Juros e encargos", "Outros",
];

const DATA = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const centavos = (v) => Math.round(Number(v) * 100);
const exigirData = (d, nome) => {
  if (!DATA.test(d || "")) throw new Error(`${nome} precisa ser uma data YYYY-MM-DD`);
};
const exigirValor = (v, nome) => {
  if (typeof v !== "number" || !Number.isFinite(v)) throw new Error(`${nome} precisa ser um número`);
};
// "Cartão Itaú" e "itau" são o mesmo: compara sem acento, sem caixa e sem palavras genéricas.
const palavras = (t) =>
  String(t).normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().split(/[^a-z0-9]+/)
    .filter((p) => p.length > 1 && !["cartao", "fatura", "conta", "credito", "de", "do", "da", "banco"].includes(p));
const mesmoNome = (a, b) => {
  const [pa, pb] = [palavras(a), palavras(b)];
  if (!pa.length || !pb.length) return false;
  const [menor, maior] = pa.length <= pb.length ? [pa, pb] : [pb, pa];
  return menor.every((p) => maior.includes(p));
};
const dias = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) / 864e5;

export const hojeBahia = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Bahia" }).format(new Date());

/* ---------------- Contas que se repetem ---------------- */
export const listarFixas = () => db.prepare("SELECT * FROM contas_fixas ORDER BY ativa DESC, mes IS NOT NULL, mes, dia, titulo").all();
export const buscarFixa = (id) => db.prepare("SELECT * FROM contas_fixas WHERE id = ?").get(id);

function vencimentoNoMes(fixa, ano, mes) {
  const ultimo = new Date(Date.UTC(ano, mes, 0)).getUTCDate();
  return `${ano}-${String(mes).padStart(2, "0")}-${String(Math.min(fixa.dia, ultimo)).padStart(2, "0")}`;
}

// Cria as contas deste mês e do próximo que ainda não existem. Devolve só as novas.
export const gerarContasFixas = db.transaction((hoje = hojeBahia()) => {
  const [ano, mes] = hoje.split("-").map(Number);
  const novas = [];
  for (const f of listarFixas().filter((x) => x.ativa)) {
    for (const [a, m] of [[ano, mes], mes === 12 ? [ano + 1, 1] : [ano, mes + 1]]) {
      if (f.mes && f.mes !== m) continue;
      const vencimento = vencimentoNoMes(f, a, m);
      if (vencimento < f.inicio || (f.fim && vencimento > f.fim)) continue;
      const nova = db.prepare("INSERT OR IGNORE INTO contas_fixas_geradas (fixa_id, competencia) VALUES (?, ?)").run(f.id, vencimento.slice(0, 7));
      if (!nova.changes) continue;
      // Já anotada à mão neste mês? Aproveita, em vez de duplicar.
      const jaTem = listarContas().find((c) => !c.fixa_id && c.vencimento.slice(0, 7) === vencimento.slice(0, 7) && mesmoNome(c.titulo, f.titulo));
      const conta = jaTem || criarConta({ titulo: f.titulo, valor: f.valor, vencimento, categoria: f.categoria });
      db.prepare("UPDATE contas_pagar SET fixa_id = ? WHERE id = ?").run(f.id, conta.id);
      if (!jaTem) novas.push(buscarConta(conta.id));
    }
  }
  return novas;
});

// Cria ou muda uma conta fixa. A mudança vale também para as que já estão em aberto, de hoje em diante.
export const salvarFixa = db.transaction((dados, hoje = hojeBahia()) => {
  const antes = dados.id ? buscarFixa(dados.id) : null;
  if (dados.id && !antes) throw new Error(`não existe conta fixa com id ${dados.id}`);
  const f = { valor: null, mes: null, categoria: null, lembrar_dias: 3, inicio: hoje, fim: null, ativa: 1, ...antes };
  for (const c of ["titulo", "valor", "dia", "mes", "categoria", "lembrar_dias", "fim", "ativa"]) if (c in dados) f[c] = dados[c];
  f.titulo = String(f.titulo || "").trim();
  if (!f.titulo) throw new Error("falta o nome da conta");
  if (!Number.isInteger(f.dia) || f.dia < 1 || f.dia > 31) throw new Error("o dia precisa ser de 1 a 31");
  if (f.mes != null && (!Number.isInteger(f.mes) || f.mes < 1 || f.mes > 12)) throw new Error("o mês precisa ser de 1 a 12");
  if (f.valor != null) exigirValor(f.valor, "o valor");
  if (f.fim) exigirData(f.fim, "o fim");
  if (!Number.isInteger(f.lembrar_dias) || f.lembrar_dias < 0 || f.lembrar_dias > 30) throw new Error("os dias de aviso vão de 0 a 30");
  f.ativa = f.ativa ? 1 : 0;

  if (!antes) {
    const igual = listarFixas().find((x) => x.ativa && x.dia === f.dia && x.mes === f.mes && mesmoNome(x.titulo, f.titulo));
    if (igual) throw new Error(`já existe a conta fixa "${igual.titulo}" (id ${igual.id}) nesse dia; para mudar, use o id dela`);
    f.id = db.prepare(
      "INSERT INTO contas_fixas (titulo, valor, dia, mes, categoria, lembrar_dias, inicio, fim, ativa) VALUES (@titulo, @valor, @dia, @mes, @categoria, @lembrar_dias, @inicio, @fim, @ativa)"
    ).run(f).lastInsertRowid;
    return { fixa: buscarFixa(f.id), novas: gerarContasFixas(hoje), mudadas: [], removidas: [] };
  }

  if (!antes.ativa && f.ativa) f.inicio = hoje;
  db.prepare(
    "UPDATE contas_fixas SET titulo=@titulo, valor=@valor, dia=@dia, mes=@mes, categoria=@categoria, lembrar_dias=@lembrar_dias, inicio=@inicio, fim=@fim, ativa=@ativa WHERE id=@id"
  ).run(f);
  const abertas = listarContas().filter((c) => c.fixa_id === f.id && c.status !== "pago" && c.vencimento >= hoje);
  const mudadas = [], removidas = [];
  for (const c of abertas) {
    const [a, m] = c.vencimento.split("-").map(Number);
    const vencimento = vencimentoNoMes(f, a, m);
    if (!f.ativa || (f.fim && vencimento > f.fim) || (f.mes && f.mes !== m)) {
      db.prepare("DELETE FROM contas_pagar WHERE id = ?").run(c.id);
      db.prepare("DELETE FROM contas_fixas_geradas WHERE fixa_id = ? AND competencia = ?").run(f.id, c.vencimento.slice(0, 7));
      removidas.push(c);
      continue;
    }
    // O valor que veio da fatura daquele mês é o certo: só troca se ele ainda era o antigo.
    const valor = c.valor === antes.valor ? f.valor : c.valor;
    mudadas.push(atualizarConta(c.id, { titulo: f.titulo, categoria: f.categoria, valor, vencimento }));
  }
  return { fixa: buscarFixa(f.id), novas: f.ativa ? gerarContasFixas(hoje) : [], mudadas, removidas };
});

// O que precisa aparecer no aviso de hoje: atrasadas e as que entram no prazo de aviso de cada uma.
export function contasParaAvisar(hoje = hojeBahia()) {
  const prazo = new Map(listarFixas().map((f) => [f.id, f.lembrar_dias]));
  return listarContas().filter((c) => c.status !== "pago" && (Date.parse(c.vencimento) - Date.parse(hoje)) / 864e5 <= (prazo.get(c.fixa_id) ?? 3));
}

/* ---------------- Faturas e gastos ---------------- */
export const listarFaturas = () =>
  db.prepare("SELECT f.*, (SELECT COUNT(*) FROM gastos g WHERE g.fatura_id = f.id) AS itens FROM faturas f ORDER BY vencimento DESC, id DESC").all();

function inserirGasto(g, fatura) {
  exigirData(g.data, `a data de "${g.descricao}"`);
  exigirValor(g.valor, `o valor de "${g.descricao}"`);
  if (!String(g.descricao || "").trim()) throw new Error("há um gasto sem descrição");
  return db.prepare("INSERT INTO gastos (fatura_id, data, mes, descricao, valor, categoria, parcela) VALUES (?, ?, ?, ?, ?, ?, ?)").run(
    fatura?.id ?? null, g.data, (fatura?.vencimento || g.data).slice(0, 7), String(g.descricao).trim().slice(0, 200), g.valor,
    CATEGORIAS_GASTO.includes(g.categoria) ? g.categoria : "Outros", g.parcela || null
  ).lastInsertRowid;
}

// Guarda a fatura inteira e deixa a conta a pagar com o valor certo. Mandar a mesma de novo substitui.
export const registrarFatura = db.transaction(({ cartao, vencimento, total, lancamentos }) => {
  cartao = String(cartao || "").replace(/\d{5,}/g, (n) => n.slice(-4)).trim(); // nunca o número inteiro
  if (!cartao) throw new Error("falta o nome do cartão");
  exigirData(vencimento, "o vencimento");
  exigirValor(total, "o total");
  if (!lancamentos?.length) throw new Error("a fatura veio sem lançamentos");

  const anterior = listarFaturas().find((f) => f.vencimento === vencimento && mesmoNome(f.cartao, cartao));
  if (anterior) db.prepare("DELETE FROM faturas WHERE id = ?").run(anterior.id);
  const id = db.prepare("INSERT INTO faturas (cartao, vencimento, total) VALUES (?, ?, ?)").run(cartao, vencimento, total).lastInsertRowid;
  for (const l of lancamentos) inserirGasto(l, { id, vencimento });

  const perto = (c) => dias(c.vencimento, vencimento) <= 6;
  let conta =
    (anterior?.conta_id && buscarConta(anterior.conta_id)) ||
    listarContas().find((c) => perto(c) && mesmoNome(c.titulo, cartao) && (c.status !== "pago" || centavos(c.valor) === centavos(total)));
  if (conta) {
    if (conta.status !== "pago") conta = atualizarConta(conta.id, { valor: total, vencimento });
  } else if (total > 0) {
    conta = criarConta({ titulo: `Fatura ${cartao}`, valor: total, vencimento, categoria: "cartao" });
  }
  if (conta) db.prepare("UPDATE faturas SET conta_id = ? WHERE id = ?").run(conta.id, id);
  const soma = lancamentos.reduce((s, l) => s + centavos(l.valor), 0) / 100;
  return { id, conta, soma, diferenca: (centavos(total) - centavos(soma)) / 100, substituiu: !!anterior, itens: lancamentos.length };
});

export const registrarGastos = db.transaction((lista) => lista.map((g) => inserirGasto(g, null)));
export const apagarFatura = (id) => db.prepare("DELETE FROM faturas WHERE id = ?").run(id).changes;
export const apagarGasto = (id) => db.prepare("DELETE FROM gastos WHERE id = ?").run(id).changes;
export function mudarCategoriaGasto(id, categoria) {
  if (!CATEGORIAS_GASTO.includes(categoria)) throw new Error("categoria desconhecida");
  return db.prepare("UPDATE gastos SET categoria = ? WHERE id = ?").run(categoria, id).changes;
}

// As somas são feitas aqui, não pela IA: conta de dinheiro não pode ser de cabeça.
export function resumoGastos({ de, ate, categoria, busca } = {}) {
  const mesAtual = hojeBahia().slice(0, 7);
  ate = /^\d{4}-\d{2}$/.test(ate || "") ? ate : de || mesAtual;
  de = /^\d{4}-\d{2}$/.test(de || "") ? de : ate;
  const alvo = busca ? palavras(busca) : [];
  const itens = db
    .prepare("SELECT g.*, f.cartao FROM gastos g LEFT JOIN faturas f ON f.id = g.fatura_id WHERE g.mes BETWEEN ? AND ? ORDER BY g.valor DESC, g.data")
    .all(de, ate)
    .filter((g) => (!categoria || g.categoria === categoria) && (!alvo.length || alvo.every((p) => palavras(g.descricao).join(" ").includes(p))));
  const somar = (chave) => {
    const m = new Map();
    for (const g of itens) m.set(chave(g), (m.get(chave(g)) || 0) + centavos(g.valor));
    return [...m].map(([nome, c]) => ({ nome, total: c / 100 }));
  };
  return {
    de, ate,
    total: itens.reduce((s, g) => s + centavos(g.valor), 0) / 100,
    categorias: somar((g) => g.categoria).sort((a, b) => b.total - a.total),
    meses: somar((g) => g.mes).sort((a, b) => a.nome.localeCompare(b.nome)),
    itens,
  };
}
