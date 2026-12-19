import { useEffect, useState } from "react";
import { listarCirurgias, listarCompromissos, listarContasJatai, listarRelatorios } from "./api.js";

const PARA_RESOLVER = ["Rascunho", "Pendente (ação nossa)", "A confirmar"];

// O dia na tela de abertura: cirurgias, tarefas (com as atrasadas), contas e relatórios.
export default function MeuDia({ hoje, tarefas, contas, concluir, irPara }) {
  const [cirurgias, setCirurgias] = useState(null); // null = buscando, false = sem resposta
  const [google, setGoogle] = useState([]); // texto = o que houve de errado
  const [jatai, setJatai] = useState([]); // false = sem resposta
  const [relatorios, setRelatorios] = useState(0);

  useEffect(() => {
    listarCirurgias(hoje, hoje).then(setCirurgias).catch(() => setCirurgias(false));
    listarCompromissos(hoje, hoje).then(setGoogle).catch((e) => setGoogle(e.message || "Não consegui ler o Google Agenda agora."));
    listarContasJatai().then(setJatai).catch(() => setJatai(false));
    listarRelatorios()
      .then((d) => setRelatorios(d.relatorios.filter((r) => PARA_RESOLVER.includes(r.situacao)).length))
      .catch(() => {});
  }, [hoje]);

  const abertas = tarefas.filter((t) => t.status !== "concluida" && t.data);
  const deHoje = abertas.filter((t) => t.data === hoje).sort((a, b) => (a.hora || "99").localeCompare(b.hora || "99"));
  const atrasadas = abertas.filter((t) => t.data < hoje);
  const vencendo = contas.filter((c) => c.status !== "pago" && c.vencimento <= hoje);
  // Contas da fazenda: atrasadas e as que vencem em até 7 dias.
  const limite = new Date(`${hoje}T12:00:00`);
  limite.setDate(limite.getDate() + 7);
  const ate = `${limite.getFullYear()}-${String(limite.getMonth() + 1).padStart(2, "0")}-${String(limite.getDate()).padStart(2, "0")}`;
  const fazenda = (jatai || []).filter((c) => c.vencimento <= ate);
  const compromissos = Array.isArray(google) ? google : [];
  const livre = Array.isArray(google) && !google.length && jatai && !fazenda.length && !deHoje.length && !atrasadas.length && !vencendo.length && !relatorios && Array.isArray(cirurgias) && !cirurgias.length;

  return (
    <section className="meu-dia" aria-label="Seu dia">
      {cirurgias === false && <p className="dica">Não consegui buscar as cirurgias agora.</p>}
      {!Array.isArray(google) && <p className="dica">{google}</p>}
      {[
        ...(cirurgias || []).map((c, i) => ({
          chave: "c" + i, hora: c.horario, rotulo: c.horario || "—", titulo: c.procedimento,
          detalhe: ["Cirurgia", c.paciente, c.hospital].filter(Boolean).join(" · "),
        })),
        ...compromissos.map((e) => ({
          chave: "g" + e.id, hora: e.data < hoje ? null : e.hora, rotulo: (e.data === hoje && e.hora) || "Hoje", titulo: e.titulo,
          detalhe: ["Google Agenda", e.local].filter(Boolean).join(" · "),
        })),
        ...deHoje.map((t) => ({ chave: "t" + t.id, hora: t.hora, rotulo: t.hora || "Hoje", titulo: t.titulo, tarefa: t })),
      ].sort((a, b) => (a.hora || "99").localeCompare(b.hora || "99")).map((x) => (
        <div key={x.chave} className="dia-linha">
          <span className="dia-hora">{x.rotulo}</span>
          <span><strong>{x.titulo}</strong>{x.detalhe && <small>{x.detalhe}</small>}</span>
          {x.tarefa && <button type="button" onClick={() => concluir(x.tarefa)}>Feito</button>}
        </div>
      ))}
      {jatai === false && <p className="dica">Não consegui buscar as contas do Jataí agora.</p>}
      {fazenda.slice(0, 4).map((c) => (
        <div key={"j" + c.id} className="dia-linha">
          <span className="dia-hora">{c.vencimento.slice(8)}/{c.vencimento.slice(5, 7)}</span>
          <span>
            <strong>{c.titulo}</strong>
            <small>
              {["Fazenda Jataí", c.valor != null && Number(c.valor).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }), c.vencimento < hoje && "atrasada"].filter(Boolean).join(" · ")}
            </small>
          </span>
        </div>
      ))}
      {fazenda.length > 4 && <button type="button" className="dia-resumo" onClick={() => irPara("tarefas")}>mais {fazenda.length - 4} do Jataí</button>}
      {atrasadas.length > 0 && <button type="button" className="dia-resumo" onClick={() => irPara("tarefas")}>{atrasadas.length} {atrasadas.length === 1 ? "tarefa atrasada" : "tarefas atrasadas"}</button>}
      {vencendo.length > 0 && <button type="button" className="dia-resumo" onClick={() => irPara("tarefas")}>{vencendo.length} {vencendo.length === 1 ? "conta para pagar" : "contas para pagar"}</button>}
      {relatorios > 0 && <button type="button" className="dia-resumo" onClick={() => irPara("relatorios")}>{relatorios} {relatorios === 1 ? "relatório para resolver" : "relatórios para resolver"}</button>}
      {livre && <p className="dica">Nada marcado para hoje.</p>}
    </section>
  );
}
