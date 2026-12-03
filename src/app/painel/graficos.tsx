/* Gráficos do Painel, em SVG desenhado à mão: são poucas formas, e um pacote
   de gráficos custaria mais do que o gráfico. As cores saem dos tokens. */

export type PontoDoDia = { dia: string; total: number; pedidos: number };

export function moeda(valor: number | string, casas?: number) {
  const v = Number(valor);
  return v.toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
    minimumFractionDigits: casas ?? 2,
    maximumFractionDigits: casas ?? 2,
  });
}

export function numero(v: number | string) {
  return Number(v).toLocaleString("pt-BR");
}

const dataCurta = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

/** Escala "redonda" para o eixo: 4 divisões de valor bonito. */
function teto(maior: number) {
  if (maior <= 0) return 4;
  const bruto = maior / 4;
  const ordem = 10 ** Math.floor(Math.log10(bruto));
  const passo = [1, 2, 2.5, 5, 10].map((m) => m * ordem).find((p) => p >= bruto) ?? 10 * ordem;
  return passo * 4;
}

/** Vendas (ou pedidos) por dia, em área — igual ao "Total Vendas" da Lexos. */
export function GraficoPorDia({ dias, emReais }: { dias: PontoDoDia[]; emReais: boolean }) {
  const valor = (d: PontoDoDia) => (emReais ? Number(d.total) : d.pedidos);
  const maior = Math.max(0, ...dias.map(valor));
  if (dias.length === 0 || maior <= 0) {
    return <p className="m-0 py-10 text-center text-[13px] text-suave">Nenhuma venda no período escolhido.</p>;
  }

  const W = 1000, H = 230, PL = emReais ? 78 : 40, PR = 14, PT = 12, PB = 30;
  const max = teto(maior);
  const x = (i: number) => (dias.length === 1 ? (PL + W - PR) / 2 : PL + (i * (W - PL - PR)) / (dias.length - 1));
  const y = (v: number) => PT + (H - PT - PB) * (1 - v / max);
  const melhor = dias.reduce((m, d, i) => (valor(d) > valor(dias[m]) ? i : m), 0);
  const linha = dias.map((d, i) => `${x(i).toFixed(1)},${y(valor(d)).toFixed(1)}`).join(" ");
  const area = `M${x(0).toFixed(1)},${y(0)} L${linha.replaceAll(" ", " L")} L${x(dias.length - 1).toFixed(1)},${y(0)} Z`;
  const passo = Math.max(1, Math.ceil(dias.length / 7));
  const comPontos = dias.length <= 62;
  const rotEixo = (v: number) => (emReais ? (v === 0 ? "0" : moeda(v, 0)) : String(v));

  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" className="block h-auto w-full">
      <title>{emReais ? "Vendas por dia" : "Pedidos por dia"}</title>
      {[0, 1, 2, 3, 4].map((k) => {
        const v = (max / 4) * k;
        return (
          <g key={k}>
            <line x1={PL} x2={W - PR} y1={y(v)} y2={y(v)} stroke="var(--color-linha-suave)" />
            <text x={PL - 8} y={y(v) + 4} textAnchor="end" fontSize="10.5" fontFamily="var(--font-mono)" fill="var(--color-suave)">
              {rotEixo(v)}
            </text>
          </g>
        );
      })}
      <path d={area} fill="var(--color-tinta)" opacity="0.07" />
      <polyline points={linha} fill="none" stroke="var(--color-tinta)" strokeWidth="1.8" strokeLinejoin="round" />
      {dias.map((d, i) =>
        comPontos || i === melhor ? (
          <circle
            key={d.dia}
            cx={x(i)}
            cy={y(valor(d))}
            r={i === melhor ? 4 : 2.4}
            fill={i === melhor ? "var(--color-champanhe)" : "var(--color-superficie)"}
            stroke="var(--color-tinta)"
            strokeWidth="1.4"
          >
            <title>{`${dataCurta(d.dia)} · ${moeda(d.total)} · ${d.pedidos} ${d.pedidos === 1 ? "pedido" : "pedidos"}`}</title>
          </circle>
        ) : null,
      )}
      {dias.map((d, i) =>
        i % passo === 0 || i === dias.length - 1 ? (
          <text key={`r${d.dia}`} x={x(i)} y={H - 9} textAnchor="middle" fontSize="10.5" fontFamily="var(--font-mono)" fill="var(--color-suave)">
            {dataCurta(d.dia)}
          </text>
        ) : null,
      )}
    </svg>
  );
}

export const CORES_CONTAS = ["#16181c", "#d7bf96", "#7d8a86", "#b08a4e", "#3d4a50", "#e7d8bc", "#5d6067"];

export function Rosca({ fatias, centro, legenda }: { fatias: { nome: string; valor: number }[]; centro: string; legenda: string }) {
  const total = fatias.reduce((s, f) => s + f.valor, 0) || 1;
  const r = 70, C = 2 * Math.PI * r;
  // Onde cada fatia começa: a soma das anteriores, calculada antes de desenhar.
  const inicios = fatias.map((_, i) => fatias.slice(0, i).reduce((s, f) => s + (C * f.valor) / total, 0));
  return (
    <svg viewBox="0 0 180 180" role="img" className="mx-auto block h-auto w-full max-w-[190px]">
      <title>{legenda}</title>
      <circle r={r} cx="90" cy="90" fill="none" stroke="var(--color-fundo)" strokeWidth="22" />
      {fatias.map((f, i) => {
        const L = (C * f.valor) / total;
        return (
          <circle
            key={f.nome}
            r={r}
            cx="90"
            cy="90"
            fill="none"
            stroke={CORES_CONTAS[i % CORES_CONTAS.length]}
            strokeWidth="22"
            strokeDasharray={`${L.toFixed(2)} ${(C - L).toFixed(2)}`}
            strokeDashoffset={(-inicios[i]).toFixed(2)}
            transform="rotate(-90 90 90)"
          >
            <title>{f.nome}</title>
          </circle>
        );
      })}
      <text x="90" y="88" textAnchor="middle" fontSize="15" fontWeight="600" fontFamily="var(--font-mono)" fill="var(--color-tinta)">
        {centro}
      </text>
      <text x="90" y="105" textAnchor="middle" fontSize="10.5" fill="var(--color-suave)">
        no período
      </text>
    </svg>
  );
}

export function PedidosPorHora({ horas }: { horas: { hora: number; pedidos: number }[] }) {
  const maior = Math.max(0, ...horas.map((h) => h.pedidos));
  if (maior === 0) return <p className="m-0 py-10 text-center text-[13px] text-suave">Nenhum pedido no período escolhido.</p>;
  const W = 560, H = 210, PL = 36, PB = 28, PT = 10;
  const max = teto(maior);
  const bw = (W - PL - 6) / 24;
  const y = (v: number) => PT + (H - PT - PB) * (1 - v / max);
  const pico = horas.reduce((m, h) => (h.pedidos > m.pedidos ? h : m), horas[0]).hora;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" className="block h-auto w-full">
      <title>Pedidos por hora do pagamento</title>
      {[0, 1, 2, 3, 4].map((k) => {
        const v = (max / 4) * k;
        return (
          <g key={k}>
            <line x1={PL} x2={W - 4} y1={y(v)} y2={y(v)} stroke="var(--color-linha-suave)" />
            <text x={PL - 6} y={y(v) + 4} textAnchor="end" fontSize="10.5" fontFamily="var(--font-mono)" fill="var(--color-suave)">
              {numero(v)}
            </text>
          </g>
        );
      })}
      {horas.map((h) => (
        <rect
          key={h.hora}
          x={PL + h.hora * bw + 2}
          y={y(h.pedidos)}
          width={bw - 4}
          height={y(0) - y(h.pedidos)}
          rx="2"
          fill={h.hora === pico ? "var(--color-champanhe)" : "#3d4249"}
          stroke={h.hora === pico ? "var(--color-tinta)" : "none"}
        >
          <title>{`${h.hora}h · ${h.pedidos} ${h.pedidos === 1 ? "pedido" : "pedidos"}`}</title>
        </rect>
      ))}
      {Array.from({ length: 8 }, (_, k) => k * 3).map((h) => (
        <text key={h} x={PL + h * bw + bw / 2} y={H - 9} textAnchor="middle" fontSize="10.5" fontFamily="var(--font-mono)" fill="var(--color-suave)">
          {h}h
        </text>
      ))}
    </svg>
  );
}
