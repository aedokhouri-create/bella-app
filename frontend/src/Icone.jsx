// Ícones em linha, no mesmo traço, para o app inteiro.
const TRACOS = {
  conversa: "M21 12a8 8 0 0 1-8 8H4l2-3a8 8 0 1 1 15-5Z",
  agenda: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4",
  relatorios: "M6 3h8l5 5v13H6zM14 3v5h5M9 13h7M9 17h5",
  contatos: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4 21a8 8 0 0 1 16 0",
  cofre: "M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4",
  menu: "M5 12h.01M12 12h.01M19 12h.01",
  som: "M4 9v6h4l5 4V5L8 9zM17 9a4 4 0 0 1 0 6",
  mudo: "M4 9v6h4l5 4V5L8 9zM17 10l4 4M21 10l-4 4",
  mic: "M12 15a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3ZM6 12a6 6 0 0 0 12 0M12 18v3",
  enviar: "M12 19V5M6 11l6-6 6 6",
  voz: "M4 10v4M8 7v10M12 4v16M16 7v10M20 10v4",
  foto: "M4 8h4l2-3h4l2 3h4v11H4zM12 16a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z",
  busca: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14ZM20 20l-4-4",
  seta: "M9 6l6 6-6 6",
  compartilhar: "M12 15V4M8 8l4-4 4 4M5 13v7h14v-7",
  fechar: "M6 6l12 12M18 6 6 18",
  mais: "M12 5v14M5 12h14",
  receita: "M5 3h14v18H5zM12 8v8M8 12h8",
  copiar: "M9 9h11v11H9zM5 15H4V4h11v1",
  colar: "M8 5H5v16h14V5h-3M9 3h6v4H9zM12 11v6M9.5 14.5 12 17l2.5-2.5",
  lista: "M4 7l1.5 1.5L8 6M4 16l1.5 1.5L8 15M12 7h8M12 17h8",
  certo: "M5 13l4 4L19 7",
  lixo: "M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13",
};

export default function Icone({ nome, tamanho = 22 }) {
  return (
    <svg width={tamanho} height={tamanho} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth={nome === "menu" ? 3 : 1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={TRACOS[nome]} />
    </svg>
  );
}
