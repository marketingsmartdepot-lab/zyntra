import Link from "next/link";
import { criarClienteServidor } from "@/lib/supabase/server";
import { Botao } from "@/components/botao";

/**
 * As contagens: a que está aberta e as que já fecharam.
 *
 * Só uma aberta por vez, e isso é regra do banco, não da tela: duas contagens
 * no mesmo galpão disputariam o mesmo saldo, e a segunda a fechar ajustaria
 * contra um número que a primeira acabou de mudar.
 */
export async function Contagens({
  aberta,
  podeLancar,
  abrir,
}: {
  aberta: { id: string; rotulo: string | null; aberto_em: string } | null;
  podeLancar: boolean;
  abrir: (formData: FormData) => Promise<void>;
}) {
  const supabase = await criarClienteServidor();

  const { data } = await supabase
    .from("inventarios")
    .select("id, rotulo, situacao, aberto_em, fechado_em")
    .order("aberto_em", { ascending: false })
    .limit(20);

  const todas = (data ?? []) as {
    id: string;
    rotulo: string | null;
    situacao: string;
    aberto_em: string;
    fechado_em: string | null;
  }[];

  return (
    <div className="flex flex-1 flex-col">
      {aberta ? (
        <section className="border-b border-atencao-linha bg-atencao-bg px-5 py-4">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
            <div className="min-w-0">
              <span className="block text-[10.5px] font-semibold uppercase tracking-[0.13em] text-atencao">
                Contagem aberta
              </span>
              <span className="mt-[2px] block text-[15px] font-semibold">
                {aberta.rotulo ?? "sem rótulo"}
              </span>
              <span className="mt-[2px] block text-[12px] text-atencao">
                desde{" "}
                {new Date(aberta.aberto_em).toLocaleString("pt-BR", {
                  day: "2-digit",
                  month: "2-digit",
                  hour: "2-digit",
                  minute: "2-digit",
                  timeZone: "America/Sao_Paulo",
                })}
              </span>
            </div>

            <Link
              href={`/contagem/${aberta.id}`}
              className="ml-auto rounded-lg bg-tinta px-4 py-[9px] text-[13px] font-semibold text-white"
            >
              Continuar contando
            </Link>
          </div>
        </section>
      ) : (
        <section className="border-b border-linha px-5 py-4">
          {podeLancar ? (
            <form className="flex flex-wrap items-end gap-3">
              <span className="min-w-0">
                <label
                  htmlFor="rotulo-contagem"
                  className="mb-[5px] block text-[10.5px] font-semibold uppercase tracking-[0.13em] text-suave"
                >
                  Rótulo da contagem
                </label>
                <input
                  id="rotulo-contagem"
                  name="rotulo"
                  placeholder="ex.: Saldo inicial, ou Dezembro/26 rua A"
                  className="w-[320px] max-w-full rounded-lg border border-linha bg-superficie px-3 py-[8px] text-[13px]"
                />
              </span>
              <Botao
                formAction={abrir}
                trabalhando="Abrindo…"
                className="rounded-lg bg-tinta px-4 py-[9px] text-[13px] font-semibold text-white"
              >
                Abrir contagem
              </Botao>
              <span className="max-w-[52ch] text-[12px] leading-relaxed text-suave">
                Abrir já leva para a tela de bipar. O rótulo aparece no motivo
                de cada ajuste — <b className="font-semibold">Saldo inicial</b> é
                um bom nome para a primeira.
              </span>
            </form>
          ) : (
            <p className="max-w-[60ch] text-[12.5px] leading-relaxed text-suave">
              Nenhuma contagem aberta. Abrir e fechar contagem exige a
              permissão <b className="font-semibold">Lançar no estoque</b> —
              fechar é o ato que lança os ajustes na razão.
            </p>
          )}
        </section>
      )}

      {todas.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse">
            <thead>
              <tr>
                <th className="w-[240px] border-b border-linha bg-fundo px-3 py-2 text-left text-[10.5px] font-semibold uppercase tracking-[0.13em] text-suave">
                  Contagem
                </th>
                <th className="w-[110px] border-b border-linha bg-fundo px-3 py-2 text-left text-[10.5px] font-semibold uppercase tracking-[0.13em] text-suave">
                  Situação
                </th>
                <th className="w-[128px] border-b border-linha bg-fundo px-3 py-2 text-left text-[10.5px] font-semibold uppercase tracking-[0.13em] text-suave">
                  Aberta
                </th>
                <th className="w-[128px] border-b border-linha bg-fundo px-3 py-2 text-left text-[10.5px] font-semibold uppercase tracking-[0.13em] text-suave">
                  Fechada
                </th>
                <th className="border-b border-linha bg-fundo px-3 py-2 text-left text-[10.5px] font-semibold uppercase tracking-[0.13em] text-suave" />
              </tr>
            </thead>
            <tbody>
              {todas.map((c) => (
                <tr key={c.id}>
                  <td className="border-b border-linha-suave px-3 py-[9px] text-[13px]">
                    {c.rotulo ?? <span className="text-suave">sem rótulo</span>}
                  </td>
                  <td className="border-b border-linha-suave px-3 py-[9px]">
                    <span
                      className={`inline-block whitespace-nowrap rounded-full border px-[7px] py-[2px] text-[10.5px] font-semibold ${
                        c.situacao === "aberto"
                          ? "border-atencao-linha bg-atencao-bg text-atencao"
                          : c.situacao === "fechado"
                            ? "border-ok-linha bg-ok-bg text-ok"
                            : "border-linha bg-fundo text-suave"
                      }`}
                    >
                      {c.situacao === "aberto"
                        ? "Aberta"
                        : c.situacao === "fechado"
                          ? "Fechada"
                          : "Cancelada"}
                    </span>
                  </td>
                  <td className="border-b border-linha-suave px-3 py-[9px] font-mono text-[11.5px] text-suave">
                    {new Date(c.aberto_em).toLocaleString("pt-BR", {
                      day: "2-digit",
                      month: "2-digit",
                      hour: "2-digit",
                      minute: "2-digit",
                      timeZone: "America/Sao_Paulo",
                    })}
                  </td>
                  <td className="border-b border-linha-suave px-3 py-[9px] font-mono text-[11.5px] text-suave">
                    {c.fechado_em
                      ? new Date(c.fechado_em).toLocaleString("pt-BR", {
                          day: "2-digit",
                          month: "2-digit",
                          hour: "2-digit",
                          minute: "2-digit",
                          timeZone: "America/Sao_Paulo",
                        })
                      : "—"}
                  </td>
                  <td className="border-b border-linha-suave px-3 py-[9px]">
                    <Link
                      href={`/contagem/${c.id}`}
                      className="text-[12px] text-tinta underline decoration-linha underline-offset-[3px]"
                    >
                      ver
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {todas.length === 0 && (
        <div className="flex flex-1 items-center justify-center px-6 py-16">
          <div className="max-w-[50ch] text-center">
            <h2 className="text-[18px] font-bold tracking-[-0.02em]">
              Nenhuma contagem ainda
            </h2>
            <p className="mt-2 text-[13px] leading-relaxed text-suave">
              A primeira contagem é o saldo inicial: ela não compara com nada,
              porque não há nada — cada SKU contado nasce na razão com o que
              você achou na prateleira.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
