"use client";

import { useState } from "react";

/**
 * A foto do produto, que admite estar quebrada.
 *
 * 69 fotos do catálogo são links assinados do S3 do Bling que venceram em
 * 03/10 e devolvem 403. Sem isto, a lista mostraria o ícone de imagem
 * quebrada do navegador; com isto, mostra a mesma moldura vazia de quem não
 * tem foto — porque para quem olha é a mesma coisa.
 */
export function Foto({ src, tamanho = 52 }: { src: string | null; tamanho?: number }) {
  const [quebrou, setQuebrou] = useState(false);
  const estilo = { width: tamanho, height: tamanho };

  if (!src || quebrou) {
    return (
      <div
        style={estilo}
        title="sem foto"
        className="grid place-items-center rounded-[7px] border border-dashed border-linha bg-fundo text-[#b6b2a8]"
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" style={{ width: tamanho * 0.4, height: tamanho * 0.4 }}>
          <rect x="3" y="4" width="18" height="16" rx="2" />
          <circle cx="8.5" cy="9.5" r="1.5" />
          <path d="M21 16l-5-5-5 5-2-2-4 4" />
        </svg>
      </div>
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element -- foto de terceiro (Bling, imgur), sem domínio fixo para o next/image
    <img
      src={src}
      alt=""
      loading="lazy"
      onError={() => setQuebrou(true)}
      style={estilo}
      className="block rounded-[7px] border border-linha bg-fundo object-contain"
    />
  );
}
