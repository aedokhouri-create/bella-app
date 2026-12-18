// A imagem da Bella. Enquanto a voz toca, o vídeo dela falando aparece por cima da foto.
import { useEffect, useRef, useState } from "react";

const FIM_DA_FALA = 8.9; // depois disso, no vídeo, ela só sorri

export default function BellaViva({ visual, falando }) {
  const ref = useRef(null);
  const [tocando, setTocando] = useState(false);

  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    if (falando) {
      v.currentTime = 0;
      v.play().catch(() => {}); // economia de bateria do iPhone: fica a foto
    } else {
      v.pause();
      setTocando(false);
    }
  }, [falando, visual.video]);

  return (
    <>
      <img src={visual.capa} style={{ objectPosition: visual.posicao }} alt="Bella" />
      {visual.video && (
        <video
          ref={ref}
          className={tocando ? "tocando" : ""}
          src={visual.video}
          style={{ objectPosition: visual.posicao }}
          muted
          playsInline
          preload="auto"
          aria-hidden="true"
          onPlaying={() => setTocando(true)}
          onTimeUpdate={(e) => {
            if (e.target.currentTime > FIM_DA_FALA) e.target.currentTime = 0;
          }}
        />
      )}
    </>
  );
}
