import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    serverActions: {
      // A planilha de estoque sobe por Server Action. O padrão é 1 MB; uma
      // exportação do Bling com todas as colunas passa disso. A Vercel corta
      // o corpo da requisição em 4,5 MB, então 4 MB é o teto que de fato chega.
      bodySizeLimit: "4mb",
    },
  },
};

export default nextConfig;
