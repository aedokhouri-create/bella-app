export const real = (v) => Number(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

// "1.234,56", "R$ 189,90", "189.90" ou "1.234" -> número. Vazio = null; o que não der para entender = NaN.
export function lerValor(texto) {
  const t = String(texto ?? "").replace(/[R$\s]/gi, "");
  if (!t) return null;
  if (!/^\d[\d.,]*$/.test(t)) return NaN;
  if (t.includes(",")) return Number(t.replace(/\./g, "").replace(",", "."));
  return Number(/^\d{1,3}(\.\d{3})+$/.test(t) ? t.replace(/\./g, "") : t);
}
