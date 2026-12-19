// O que a Bella sabe fazer com o dinheiro dele, pela conversa.
import { atualizarConta, buscarConta, apagarConta } from "./db.js";
import { CATEGORIAS_GASTO, apagarFatura, apagarGasto, buscarFixa, listarFaturas, listarFixas, registrarFatura, registrarGastos, resumoGastos, salvarFixa } from "./financas.js";
import { removerContaApple, removerContaGoogle, sincronizarContaApple, sincronizarContaGoogle, sincronizarFixa } from "./calendarioSync.js";

const MES = { type: "string", description: "YYYY-MM" };
const categoria = { type: "string", enum: CATEGORIAS_GASTO };
const gasto = {
  data: { type: "string", description: "YYYY-MM-DD da compra (deduza o ano pelo vencimento; compra de dezembro em fatura de janeiro é do ano anterior)" },
  descricao: { type: "string", description: "Nome legível do lugar, ex.: 'Posto Shell', não 'PG *SHELL 0921 SSA'" },
  valor: { type: "number", description: "Em reais; estorno ou crédito é negativo" },
  categoria,
  parcela: { type: "string", description: "Se for parcelada: '3/10'" },
};

export const FERRAMENTAS_FINANCAS = [
  {
    name: "salvar_conta_fixa",
    description:
      "Cadastra uma conta que SE REPETE todo mês (ou todo ano): luz, internet, aluguel, escola, condomínio, plano de saúde, " +
      "cartão, IPVA. Uma vez cadastrada, o app cria a conta de cada mês sozinho, para sempre, e avisa até ele marcar como " +
      "paga: ele não precisa repetir nada. Use também para mudar (com id): novo valor, novo dia, encerrar (ativa: false). " +
      "Várias contas de uma vez: chame uma vez para cada.",
    input_schema: {
      type: "object",
      properties: {
        id: { type: "integer", description: "Só para mudar uma existente; veja com consultar_contas_fixas" },
        titulo: { type: "string", description: "Nome curto: 'Luz', 'Cartão Itaú'" },
        dia: { type: "integer", description: "Dia do vencimento, 1 a 31" },
        valor: { type: ["number", "null"], description: "Valor fixo em reais; não preencha se muda todo mês" },
        mes: { type: ["integer", "null"], description: "1 a 12, só para conta ANUAL" },
        categoria: { type: "string", description: "moradia, cartao, saude, imposto, seguro, educacao..." },
        lembrar_dias: { type: "integer", description: "Quantos dias antes começar a avisar (padrão 3)" },
        fim: { type: ["string", "null"], description: "YYYY-MM-DD do último vencimento, se tiver data para acabar" },
        ativa: { type: "boolean" },
      },
    },
  },
  {
    name: "consultar_contas_fixas",
    description: "Lista as contas que se repetem, com id, dia e valor, e a soma mensal.",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "atualizar_conta",
    description:
      "Marca uma conta a pagar como paga, ou muda o valor, a data ou o nome só daquele mês. Ache o id com consultar_tarefas. " +
      "Para mudar todos os meses use salvar_conta_fixa. Só apague se ele pedir.",
    input_schema: {
      type: "object",
      properties: {
        id: { type: "integer" },
        status: { type: "string", enum: ["pago", "pendente"] },
        valor: { type: "number" },
        vencimento: { type: "string", description: "YYYY-MM-DD" },
        titulo: { type: "string" },
        apagar: { type: "boolean" },
      },
      required: ["id"],
    },
  },
  {
    name: "registrar_fatura",
    description:
      "Guarda uma FATURA DE CARTÃO que ele mandou (PDF ou fotos), com TODOS os lançamentos, e deixa a conta a pagar com o valor " +
      "certo. Leia todas as páginas e não pule linha. Entram compras, parcelas DESTE mês, anuidade, juros, IOF, encargos e " +
      "estornos (negativos). NÃO entram: pagamento da fatura anterior, saldo anterior, parcelas das próximas faturas, limite. " +
      "O app soma e compara com o total: se houver diferença, releia e chame de novo (substitui a anterior, não duplica). " +
      "Nunca passe o número do cartão, no máximo os 4 últimos dígitos. Boleto ou conta sem lançamentos não é fatura: use criar_conta_pagar.",
    input_schema: {
      type: "object",
      properties: {
        cartao: { type: "string", description: "Banco e final, ex.: 'Itaú 1234'. Use sempre o mesmo nome para o mesmo cartão." },
        vencimento: { type: "string", description: "YYYY-MM-DD" },
        total: { type: "number", description: "Total a pagar desta fatura" },
        lancamentos: { type: "array", items: { type: "object", properties: gasto, required: ["data", "descricao", "valor", "categoria"] } },
      },
      required: ["cartao", "vencimento", "total", "lancamentos"],
    },
  },
  {
    name: "registrar_gastos",
    description:
      "Anota gastos fora do cartão que ele contar ou mostrar (dinheiro, Pix, débito, nota fiscal): 'gastei 80 no almoço'. " +
      "Não use para compra no crédito, que já vem na fatura.",
    input_schema: {
      type: "object",
      properties: { gastos: { type: "array", items: { type: "object", properties: gasto, required: ["data", "descricao", "valor", "categoria"] } } },
      required: ["gastos"],
    },
  },
  {
    name: "consultar_gastos",
    description:
      "Soma e lista os gastos guardados, por mês e por categoria. Use SEMPRE que ele perguntar quanto gastou, onde gasta mais ou " +
      "como está o mês; nunca some de cabeça. Compra no cartão conta no mês em que a fatura vence. Para comparar, peça um período de vários meses.",
    input_schema: {
      type: "object",
      properties: { de: MES, ate: MES, categoria, busca: { type: "string", description: "Parte do nome, ex.: 'uber'" } },
    },
  },
  {
    name: "apagar_gasto",
    description: "Apaga um gasto avulso ou uma fatura inteira lançada errado. Só se ele pedir.",
    input_schema: { type: "object", properties: { gasto_id: { type: "integer" }, fatura_id: { type: "integer" } } },
  },
];

export const ehFinanca = (nome) => FERRAMENTAS_FINANCAS.some((f) => f.name === nome);
const real = (v) => Number(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const sincronizar = (c) => { sincronizarContaApple(c); sincronizarContaGoogle(c); };
const descreverFixa = (f) =>
  `id ${f.id} — ${f.titulo} — ${f.mes ? `todo ano em ${String(f.dia).padStart(2, "0")}/${String(f.mes).padStart(2, "0")}` : `todo dia ${f.dia}`} — ` +
  `${f.valor == null ? "valor varia" : real(f.valor)} — avisa ${f.lembrar_dias} dia(s) antes${f.fim ? ` — até ${f.fim}` : ""}${f.ativa ? "" : " — ENCERRADA"}`;

// Devolve o texto para a IA e as contas que mudaram (a tela mostra e se atualiza).
export function executarFinanca(nome, dados) {
  switch (nome) {
    case "salvar_conta_fixa": {
      const r = salvarFixa(dados);
      sincronizarFixa(r);
      const proximas = [...r.novas, ...r.mudadas].map((c) => c.vencimento).sort();
      return {
        texto: `Guardada: ${descreverFixa(r.fixa)}.${proximas.length ? ` Já na agenda: ${proximas.join(", ")}.` : ""} O app repete sozinho.`,
        contas: r.novas,
        mudou: true,
      };
    }
    case "consultar_contas_fixas": {
      const lista = listarFixas();
      if (!lista.length) return { texto: "Nenhuma conta fixa cadastrada ainda." };
      const mensais = lista.filter((f) => f.ativa && !f.mes);
      return {
        texto: `${lista.map(descreverFixa).join("\n")}\nSoma das mensais com valor fixo: ${real(mensais.reduce((s, f) => s + (f.valor || 0), 0))} (${mensais.filter((f) => f.valor == null).length} variam e não entram).`,
      };
    }
    case "atualizar_conta": {
      const { id, apagar, ...campos } = dados;
      const antes = buscarConta(id);
      if (!antes) throw new Error(`não existe conta com id ${id}`);
      if (campos.vencimento && !/^\d{4}-\d{2}-\d{2}$/.test(campos.vencimento)) throw new Error("vencimento precisa ser YYYY-MM-DD");
      if (apagar) {
        apagarConta(id);
        removerContaApple(antes);
        removerContaGoogle(antes);
        return { texto: `Apagada: ${antes.titulo}.${antes.fixa_id && buscarFixa(antes.fixa_id)?.ativa ? " As dos próximos meses continuam." : ""}`, mudou: true };
      }
      const c = atualizarConta(id, campos);
      sincronizar(c);
      return { texto: `Atualizada: ${c.titulo}, vence ${c.vencimento}, ${c.valor == null ? "sem valor" : real(c.valor)}, ${c.status}.`, mudou: true };
    }
    case "registrar_fatura": {
      const r = registrarFatura(dados);
      if (r.conta) sincronizar(r.conta);
      const confere = r.diferenca === 0
        ? "A soma bate com o total."
        : `ATENÇÃO: os lançamentos somam ${real(r.soma)} e a fatura diz ${real(dados.total)} (diferença de ${real(r.diferenca)}). Releia a fatura, ache o que faltou ou sobrou e chame de novo com a lista completa. Se não achar, conte a ele a diferença; não invente lançamento para fechar.`;
      return {
        texto: `Fatura guardada (id ${r.id}), ${r.itens} lançamentos.${r.substituiu ? " Substituiu a que já havia desse vencimento." : ""} ${confere}${r.conta ? ` Conta a pagar id ${r.conta.id}: ${r.conta.titulo}, vence ${r.conta.vencimento}, ${r.conta.status}.` : ""}\n${resumir({ de: dados.vencimento.slice(0, 7) })}`,
        contas: r.conta ? [r.conta] : [],
        mudou: true,
      };
    }
    case "registrar_gastos": {
      const ids = registrarGastos(dados.gastos || []);
      return { texto: `Anotado: ${dados.gastos.map((g, i) => `id ${ids[i]} ${g.descricao} ${real(g.valor)}`).join("; ")}.` };
    }
    case "consultar_gastos":
      return { texto: resumir(dados, true) };
    case "apagar_gasto": {
      const n = dados.fatura_id ? apagarFatura(dados.fatura_id) : apagarGasto(dados.gasto_id);
      if (!n) throw new Error("não achei esse lançamento");
      return { texto: "Apagado." };
    }
  }
}

function resumir(filtro, comItens = false) {
  const r = resumoGastos(filtro);
  const faturas = listarFaturas().filter((f) => f.vencimento.slice(0, 7) >= r.de && f.vencimento.slice(0, 7) <= r.ate);
  if (!r.itens.length) return `Nenhum gasto guardado de ${r.de} a ${r.ate}.`;
  const linhas = [
    `Gastos de ${r.de} a ${r.ate}: ${real(r.total)} em ${r.itens.length} lançamentos.`,
    `Por categoria: ${r.categorias.map((c) => `${c.nome} ${real(c.total)}`).join("; ")}.`,
  ];
  if (r.meses.length > 1) linhas.push(`Por mês: ${r.meses.map((m) => `${m.nome} ${real(m.total)}`).join("; ")}.`);
  linhas.push(`Faturas lidas no período: ${faturas.map((f) => `id ${f.id} ${f.cartao} vence ${f.vencimento} ${real(f.total)}`).join("; ") || "nenhuma (o total só tem gastos avulsos)"}.`);
  if (comItens) {
    linhas.push("Lançamentos, do maior para o menor:", ...r.itens.slice(0, 120).map((g) => `id ${g.id} ${g.data} ${g.descricao} ${real(g.valor)} [${g.categoria}]${g.parcela ? ` parcela ${g.parcela}` : ""}`));
    if (r.itens.length > 120) linhas.push(`(e mais ${r.itens.length - 120} menores)`);
  }
  return linhas.join("\n");
}
