import { useEffect, useState } from "react";
import { listarCirurgias, listarRelatorios } from "./api.js";

const PARA_RESOLVER = ["Rascunho", "Pendente (ação nossa)", "A confirmar"];

// O dia na tela de abertura: cirurgias, tarefas (com as atrasadas), contas e relatórios.
export default function MeuDia({ hoje, tarefas, contas, concluir, irPara }) {
  const [cirurgias, setCirurgias] = useState(null); // null = buscando, false = sem resposta
  const [relatorios, setRelatorios] = useState(0);

  useEffect(() => {
    listarCirurgias(hoje, hoje).then(setCirurgias).catch(() => setCirurgias(false));
    listarRelatorios()
      .then((d) => setRelatorios(d.relatorios.filter((r) => PARA_RESOLVER.includes(r.situacao)).length))
      .catch(() => {});
  }, [hoje]);

  const abertas = tarefas.filter((t) => t.status !== "concluida" && t.data);
  const deHoje = abertas.filter((t) => t.data === hoje).sort((a, b) => (a.hora || "99").localeCompare(b.hora || "99"));
  const atrasadas = abertas.filter((t) => t.data < hoje);
  const vencendo = contas.filter((c) => c.status !== "pago" && c.vencimento <= hoje);
  const livre = !deHoje.length && !atrasadas.length && !vencendo.length && !relatorios && Array.isArray(cirurgias) && !cirurgias.length;

  return (
    <section className="meu-dia" aria-label="Seu dia">
      {cirurgias === false && <p className="dica">Não consegui buscar as cirurgias agora.</p>}
      {(cirurgias || []).map((c, i) => (
        <div key={"c" + i} className="dia-linha">
          <span className="dia-hora">{c.horario || "—"}</span>
          <span><strong>{c.procedimento}</strong><small>Cirurgia · {[c.paciente, c.hospital].filter(Boolean).join(" · ")}</small></span>
        </div>
      ))}
      {deHoje.map((t) => (
        <div key={t.id} className="dia-linha">
          <span className="dia-hora">{t.hora || "Hoje"}</span>
          <span><strong>{t.titulo}</strong></span>
          <button type="button" onClick={() => concluir(t)}>Feito</button>
        </div>
      ))}
      {atrasadas.length > 0 && <button type="button" className="dia-resumo" onClick={() => irPara("tarefas")}>{atrasadas.length} {atrasadas.length === 1 ? "tarefa atrasada" : "tarefas atrasadas"}</button>}
      {vencendo.length > 0 && <button type="button" className="dia-resumo" onClick={() => irPara("tarefas")}>{vencendo.length} {vencendo.length === 1 ? "conta para pagar" : "contas para pagar"}</button>}
      {relatorios > 0 && <button type="button" className="dia-resumo" onClick={() => irPara("relatorios")}>{relatorios} {relatorios === 1 ? "relatório para resolver" : "relatórios para resolver"}</button>}
      {livre && <p className="dica">Nada marcado para hoje.</p>}
    </section>
  );
}
