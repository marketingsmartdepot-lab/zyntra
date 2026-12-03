import Link from "next/link";
import { criarClienteServidor } from "@/lib/supabase/server";
import { NOME_DO_TIPO } from "./saldo";

/**
 * A razão inteira, na ordem em que aconteceu.
 *
 * É a aba que responde "o que mexeu no estoque hoje". Nada aqui se apaga nem
 * se corrige por cima — `UPDATE` e `DELETE` levantam exceção por gatilho, e
 * erro se conserta com movimento novo.
 */
export async function Movimentos() {
  const supabase = await criarClienteServidor();

  const { data } = await supabase
    .from("estoque_movimentos")
    .select(
      "id, tipo, quantidade, posicao, motivo, origem_texto, criado_em, skus(codigo, descricao)",
    )
    .order("criado_em", { ascending: false })
    .limit(200);

  const linhas = (data ?? []) as unknown as {
    id: string;
    tipo: string;
    quantidade: number;
    posicao: string | null;
    motivo: string | null;
    origem_texto: string | null;
    criado_em: string;
    skus: { codigo: string; descricao: string } | null;
  }[];

  if (linhas.length === 0) {
    return (
      <div className="flex flex-1 items-center justify-center px-6 py-16">
        <div className="max-w-[52ch] text-center">
          <h2 className="text-[18px] font-bold tracking-[-0.02em]">
            A razão está vazia
          </h2>
          <p className="mt-2 text-[13px] leading-relaxed text-suave">
            Nenhum movimento foi lançado ainda. O primeiro vem da{" "}
            <Link href="/estoque?aba=contagem" className="underline">
              primeira contagem
            </Link>{" "}
            — e o motivo dele vai dizer, por extenso, o que foi achado na
            prateleira.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse">
        <thead>
          <tr>
            <Cab largura="118px">Quando</Cab>
            <Cab largura="106px">SKU</Cab>
            <Cab>Produto</Cab>
            <Cab largura="150px">O que foi</Cab>
            <Cab>Por quê</Cab>
            <Cab largura="90px">Vão</Cab>
            <Cab largura="76px" direita>
              Qtd.
            </Cab>
          </tr>
        </thead>
        <tbody>
          {linhas.map((m) => (
            <tr key={m.id} className="hover:bg-fundo">
              <Cel>
                <span className="font-mono text-[11.5px] text-suave">
                  {new Date(m.criado_em).toLocaleString("pt-BR", {
                    day: "2-digit",
                    month: "2-digit",
                    hour: "2-digit",
                    minute: "2-digit",
                    timeZone: "America/Sao_Paulo",
                  })}
                </span>
              </Cel>
              <Cel>
                <span className="font-mono text-[12.5px] font-medium">
                  {m.skus?.codigo ?? "—"}
                </span>
              </Cel>
              <Cel>
                <span className="block text-[12.5px] leading-snug">
                  {m.skus?.descricao ?? "—"}
                </span>
              </Cel>
              <Cel>
                <span className="text-[12.5px]">
                  {NOME_DO_TIPO[m.tipo] ?? m.tipo}
                </span>
              </Cel>
              <Cel>
                <span className="block text-[12px] leading-snug text-suave">
                  {m.motivo ?? m.origem_texto ?? "—"}
                </span>
              </Cel>
              <Cel>
                {m.posicao ? (
                  <span className="rounded-[5px] border border-linha bg-fundo px-[6px] py-[2px] font-mono text-[11px]">
                    {m.posicao}
                  </span>
                ) : (
                  <span className="text-[11px] text-suave">—</span>
                )}
              </Cel>
              <Cel direita>
                <span
                  className={`font-mono text-[13px] font-semibold tabular-nums ${
                    m.quantidade > 0 ? "text-ok" : "text-critico"
                  }`}
                >
                  {m.quantidade > 0 ? `+${m.quantidade}` : m.quantidade}
                </span>
              </Cel>
            </tr>
          ))}
        </tbody>
      </table>

      {linhas.length === 200 && (
        <p className="px-5 py-3 text-[12px] text-suave">
          Os 200 movimentos mais recentes. O histórico completo de um produto
          está na aba Saldo, clicando no código dele.
        </p>
      )}
    </div>
  );
}

function Cab({
  children,
  largura,
  direita,
}: {
  children: React.ReactNode;
  largura?: string;
  direita?: boolean;
}) {
  return (
    <th
      style={largura ? { width: largura } : undefined}
      className={`whitespace-nowrap border-b border-linha bg-fundo px-3 py-2 text-[10.5px] font-semibold uppercase tracking-[0.13em] text-suave ${
        direita ? "text-right" : "text-left"
      }`}
    >
      {children}
    </th>
  );
}

function Cel({
  children,
  direita,
}: {
  children: React.ReactNode;
  direita?: boolean;
}) {
  return (
    <td
      className={`border-b border-linha-suave px-3 py-[9px] align-top ${
        direita ? "text-right" : ""
      }`}
    >
      {children}
    </td>
  );
}
