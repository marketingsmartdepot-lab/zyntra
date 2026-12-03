import { redirect } from "next/navigation";
import Link from "next/link";
import { criarClienteServidor } from "@/lib/supabase/server";
import { permissoesDeAgora } from "@/lib/permissoes";
import { Botao } from "@/components/botao";
import { CampoDoBipe } from "./campo";
import {
  biparPeca,
  desfazerBipe,
  declararVazio,
  fecharContagem,
} from "../../estoque/acoes";

export const metadata = { title: "Contagem — ZYNTRA" };

/**
 * A tela de contar: um SKU aberto por vez.
 *
 * Rota própria, fora da casca, e não uma aba do Estoque — de propósito. Quem
 * conta entra por PIN no celular e tem só `contar_estoque`: dar acesso ao
 * Estoque inteiro para ela poder bipar seria entregar o saldo de 1.494
 * produtos a quem só precisa ver um.
 *
 * É o mesmo recorte de `/separacao`, pelo mesmo motivo.
 *
 * E a tela de espera tem A MESMA FORMA da tela com o SKU aberto, só vazia.
 * Quando o bipe acerta, o produto aparece onde os olhos já estavam. Tela de
 * espera com outro desenho faz a pessoa reencontrar tudo a cada produto — é a
 * regra que a conferência da bancada já segue.
 */
export default async function PaginaContagem({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{
    sku?: string;
    vao?: string;
    bipe?: string;
    lido?: string;
    detalhe?: string;
    duplo?: string;
    vazio?: string;
    falha?: string;
  }>;
}) {
  const { id } = await params;
  const p = await searchParams;

  const supabase = await criarClienteServidor();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect(`/entrar?destino=/contagem/${id}`);

  const pode = await permissoesDeAgora();
  if (!pode.has("contar_estoque") && !pode.has("ver_estoque")) redirect("/");
  const podeFechar = pode.has("mexer_estoque");

  const { data: inv } = await supabase
    .from("inventarios")
    .select("id, rotulo, situacao, aberto_em")
    .eq("id", id)
    .maybeSingle();

  const contagem = inv as {
    id: string;
    rotulo: string | null;
    situacao: string;
    aberto_em: string;
  } | null;

  if (!contagem) redirect("/estoque?aba=contagem");

  const vao = (p.vao ?? "").trim();

  // O que já foi contado nesta contagem, com a diferença de cada vão.
  const { data: contados } = await supabase
    .from("inventarios_contagem")
    .select("sku_id, codigo, descricao, posicao, contado, saldo_na_contagem, declarado_vazio")
    .eq("inventario_id", id)
    .order("codigo");

  const fila = (contados ?? []) as {
    sku_id: string;
    codigo: string;
    descricao: string;
    posicao: string | null;
    contado: number;
    saldo_na_contagem: number | null;
    declarado_vazio: boolean;
  }[];

  // A completude por SKU: a tela mostra o incompleto ANTES de alguém fechar,
  // porque descobrir depois é descobrir tarde.
  const { data: compl } = await supabase
    .from("inventarios_completude")
    .select("sku_id, completo, vaos_que_faltam")
    .eq("inventario_id", id);

  const completude = new Map(
    ((compl ?? []) as { sku_id: string; completo: boolean; vaos_que_faltam: string[] | null }[]).map(
      (c) => [c.sku_id, c],
    ),
  );

  const aberto = p.sku
    ? (fila.find(
        (f) => f.sku_id === p.sku && (f.posicao ?? "") === vao,
      ) ?? null)
    : null;

  const incompletos = fila.filter((f) => completude.get(f.sku_id)?.completo === false);
  const comDiferenca = fila.filter(
    (f) => f.contado - (f.saldo_na_contagem ?? 0) !== 0,
  );
  const fechada = contagem.situacao !== "aberto";

  return (
    <div className="flex min-h-full flex-col bg-fundo">
      {/* Cabeçalho curto: no celular, cada linha aqui é uma linha a menos de
          contador. */}
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-grafite-linha bg-grafite px-4 py-[10px]">
        <span className="font-mono text-[12px] font-medium tracking-[0.16em] text-champanhe">
          ZYNTRA
        </span>
        <span className="min-w-0 text-[12.5px] text-cinza">
          {contagem.rotulo ?? "Contagem"}
          {fechada && " · fechada"}
        </span>
        <Link
          href="/estoque?aba=contagem"
          className="ml-auto text-[12px] text-cinza underline"
        >
          sair
        </Link>
      </header>

      {p.falha && (
        <p className="border-b border-critico-linha bg-critico-bg px-4 py-3 text-[12.5px] font-semibold text-critico">
          {p.falha === "sem_permissao"
            ? "Seu perfil não pode fechar a contagem. Chame quem lança no estoque."
            : p.falha === "inventario_sem_contagem"
              ? "Nada foi contado ainda — não há o que fechar."
              : p.falha.startsWith("erro:")
                ? `Falhou: ${p.falha.slice(5)}`
                : "Não foi possível fechar."}
        </p>
      )}

      {p.bipe && <AvisoDoBipe bipe={p.bipe} lido={p.lido} detalhe={p.detalhe} />}

      {p.duplo && (
        <div className="flex flex-wrap items-center gap-3 border-b border-critico-linha bg-critico-bg px-4 py-3">
          <span className="min-w-0 flex-1 text-[12.5px] leading-relaxed text-critico">
            <b className="font-bold">Dois bipes em menos de um segundo.</b> Peça
            na mão não troca nesse tempo — provavelmente a mesma lida duas
            vezes.
          </span>
          {aberto && !fechada && (
            <form>
              <input type="hidden" name="sku" value={aberto.sku_id} />
              <input type="hidden" name="vao" value={aberto.posicao ?? ""} />
              <Botao
                formAction={desfazerBipe.bind(null, id)}
                trabalhando="Tirando…"
                className="whitespace-nowrap rounded-lg border border-critico px-3 py-[6px] text-[12px] font-semibold text-critico"
              >
                Tirar o repetido
              </Botao>
            </form>
          )}
        </div>
      )}

      {p.vazio && (
        <p className="border-b border-linha bg-superficie px-4 py-3 text-[12.5px] text-suave">
          Vão registrado como vazio. Se depois você achar peça nele, bipar
          desfaz essa declaração.
        </p>
      )}

      <div className="flex flex-1 flex-col-reverse md:flex-row">
        {/* O SKU aberto, ou a espera com a mesma forma. */}
        <section className="flex min-w-0 flex-1 flex-col bg-superficie">
          {!fechada && (
            <form className="flex flex-wrap items-center gap-2 border-b border-linha-suave bg-fundo px-4 py-3">
              <input type="hidden" name="vao" value={vao} />
              <CampoDoBipe />
              <Botao
                formAction={biparPeca.bind(null, id)}
                trabalhando="…"
                className="rounded-lg bg-tinta px-4 py-[9px] text-[13px] font-semibold text-white"
              >
                Bipar
              </Botao>
              <span className="min-w-0 flex-1 text-[11.5px] leading-snug text-suave">
                Uma peça, um bipe. Ninguém digita quantidade.
              </span>
            </form>
          )}

          {aberto ? (
            <SkuAberto
              inventarioId={id}
              linha={aberto}
              fechada={fechada}
              incompleto={completude.get(aberto.sku_id)?.completo === false}
              faltam={completude.get(aberto.sku_id)?.vaos_que_faltam ?? null}
            />
          ) : (
            <Espera vao={vao} contados={fila.length} />
          )}

          {!fechada && (
            <div className="mt-auto flex flex-wrap items-center gap-3 border-t border-linha bg-fundo px-4 py-3">
              {podeFechar ? (
                <form>
                  <Botao
                    formAction={fecharContagem.bind(null, id)}
                    trabalhando="Fechando…"
                    className="rounded-lg bg-tinta px-4 py-[9px] text-[13px] font-semibold text-white"
                  >
                    Fechar a contagem
                  </Botao>
                </form>
              ) : (
                <span className="text-[12px] font-semibold text-suave">
                  Quem fecha a contagem é quem lança no estoque.
                </span>
              )}

              <span className="min-w-0 flex-1 text-[11.5px] leading-relaxed text-suave">
                Fechar lança{" "}
                <b className="font-semibold text-tinta">
                  {comDiferenca.length}{" "}
                  {comDiferenca.length === 1 ? "ajuste" : "ajustes"}
                </b>{" "}
                na razão — vão contado igual ao sistema não gera movimento.
                {incompletos.length > 0 && (
                  <>
                    {" "}
                    <b className="font-semibold text-critico">
                      {incompletos.length}{" "}
                      {incompletos.length === 1 ? "SKU fica de fora" : "SKUs ficam de fora"}
                    </b>{" "}
                    por não ter batido cheio.
                  </>
                )}
              </span>
            </div>
          )}
        </section>

        {/* A fila: o que já foi contado, com a diferença. No celular ela fica
            embaixo (flex-col-reverse), porque o contador tem que vir primeiro. */}
        <aside className="min-w-0 border-linha-suave bg-fundo md:w-[232px] md:border-r">
          <div className="border-b border-linha-suave px-4 py-[9px] text-[10.5px] font-semibold uppercase tracking-[0.13em] text-suave">
            Já contados · {fila.length}
          </div>
          {fila.length === 0 ? (
            <p className="px-4 py-3 text-[12px] leading-relaxed text-suave">
              Nada ainda. O primeiro bipe abre o produto e congela o saldo que
              o sistema tem dele.
            </p>
          ) : (
            <ul className="m-0 list-none p-0">
              {fila.map((f) => {
                const dif = f.contado - (f.saldo_na_contagem ?? 0);
                const incompleto = completude.get(f.sku_id)?.completo === false;
                return (
                  <li
                    key={`${f.sku_id}-${f.posicao ?? ""}`}
                    className="border-b border-linha-suave"
                  >
                    <Link
                      href={`/contagem/${id}?sku=${f.sku_id}${f.posicao ? `&vao=${encodeURIComponent(f.posicao)}` : ""}`}
                      className="flex items-baseline justify-between gap-2 px-4 py-[8px] hover:bg-superficie"
                    >
                      <span className="min-w-0">
                        <span className="block font-mono text-[12px] font-medium">
                          {f.codigo}
                        </span>
                        <span className="block font-mono text-[10.5px] text-suave">
                          {f.posicao ?? "sem posição"}
                          {incompleto && " · incompleto"}
                        </span>
                      </span>
                      <span
                        className={`whitespace-nowrap font-mono text-[12px] tabular-nums ${
                          f.declarado_vazio
                            ? "text-suave"
                            : dif > 0
                              ? "text-ok"
                              : dif < 0
                                ? "text-critico"
                                : "text-suave"
                        }`}
                      >
                        {f.declarado_vazio
                          ? "vazio"
                          : `${f.contado} · ${dif === 0 ? "igual" : dif > 0 ? `+${dif}` : dif}`}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </aside>
      </div>
    </div>
  );
}

/**
 * O produto aberto, com o contador ocupando a tela.
 *
 * O contador é grande porque é a única coisa que a pessoa precisa ler de
 * longe, com a peça na mão. O código e a posição ficam em cima só para ela
 * confirmar que abriu o produto certo.
 */
function SkuAberto({
  inventarioId,
  linha,
  fechada,
  incompleto,
  faltam,
}: {
  inventarioId: string;
  linha: {
    sku_id: string;
    codigo: string;
    descricao: string;
    posicao: string | null;
    contado: number;
    saldo_na_contagem: number | null;
    declarado_vazio: boolean;
  };
  fechada: boolean;
  incompleto: boolean;
  faltam: string[] | null;
}) {
  const sistema = linha.saldo_na_contagem ?? 0;
  const dif = linha.contado - sistema;

  return (
    <div className="flex flex-col">
      <div className="flex gap-3 px-4 pt-4">
        <div className="grid h-[52px] w-[52px] flex-none place-items-center rounded-lg border border-linha bg-fundo font-mono text-[10px] text-suave">
          {linha.codigo}
        </div>
        <div className="min-w-0">
          <span className="block font-mono text-[15px] font-medium">
            {linha.codigo}
          </span>
          <span className="mt-[2px] block text-[13px] leading-snug">
            {linha.descricao}
          </span>
          <span className="mt-[4px] block font-mono text-[11.5px] text-suave">
            {linha.posicao ? `contando o vão ${linha.posicao}` : "sem posição"}
          </span>
        </div>
      </div>

      <div className="px-4 pb-5 pt-2 text-center">
        <b className="block font-mono text-[62px] font-medium leading-none tracking-[-0.04em] tabular-nums">
          {linha.contado}
        </b>
        <span className="mt-[6px] block text-[11px] font-semibold uppercase tracking-[0.14em] text-suave">
          {linha.declarado_vazio ? "vão declarado vazio" : "peças bipadas"}
        </span>
        <span
          className={`mt-[10px] inline-block rounded-full border px-[9px] py-[3px] font-mono text-[12.5px] ${
            dif > 0
              ? "border-ok-linha bg-ok-bg text-ok"
              : dif < 0
                ? "border-critico-linha bg-critico-bg text-critico"
                : "border-linha bg-fundo text-suave"
          }`}
        >
          {linha.posicao ? "neste vão o sistema dizia" : "o sistema dizia"}{" "}
          {sistema}
          {dif !== 0 && ` · ${dif > 0 ? `+${dif}` : dif}`}
        </span>
      </div>

      {incompleto && (
        <p className="border-y border-critico-linha bg-critico-bg px-4 py-3 text-[12px] leading-relaxed text-critico">
          <b className="font-bold">Este SKU não bateu cheio.</b> O sistema diz
          que ele tem peça também em{" "}
          <b className="font-mono font-semibold">
            {(faltam ?? []).map((v) => v || "sem posição").join(", ")}
          </b>
          , e esse vão não foi contado. Fechar assim <b>não ajusta</b> este
          produto — ajustar apagaria da razão o que está lá.
        </p>
      )}

      {!fechada && (
        <div className="flex flex-wrap gap-2 border-t border-linha-suave px-4 py-3">
          <form>
            <input type="hidden" name="sku" value={linha.sku_id} />
            <input type="hidden" name="vao" value={linha.posicao ?? ""} />
            <Botao
              formAction={desfazerBipe.bind(null, inventarioId)}
              trabalhando="…"
              className="rounded-lg border border-tinta px-3 py-[8px] text-[12.5px] font-semibold text-tinta"
            >
              Desfazer último bipe
            </Botao>
          </form>

          <form>
            <input type="hidden" name="sku_codigo" value={linha.codigo} />
            <input type="hidden" name="vao" value={linha.posicao ?? ""} />
            <Botao
              formAction={declararVazio.bind(null, inventarioId)}
              trabalhando="…"
              className="rounded-lg border border-linha px-3 py-[8px] text-[12.5px] font-semibold text-suave"
            >
              Este vão está vazio
            </Botao>
          </form>

          <Link
            href={`/contagem/${inventarioId}${linha.posicao ? `?vao=${encodeURIComponent(linha.posicao)}` : ""}`}
            className="rounded-lg bg-tinta px-4 py-[8px] text-[12.5px] font-semibold text-white"
          >
            Pronto, próximo
          </Link>
        </div>
      )}
    </div>
  );
}

/** A espera, com a mesma forma da tela cheia. */
function Espera({ vao, contados }: { vao: string; contados: number }) {
  return (
    <div className="px-6 py-10 text-center">
      <b className="block text-[15px] font-semibold">Nenhum produto aberto</b>
      <p className="mx-auto mt-[6px] max-w-[42ch] text-[12.5px] leading-relaxed text-suave">
        O primeiro bipe abre o produto e congela o saldo que o sistema tem dele
        agora. Os bipes seguintes contam as peças.
        {vao && (
          <>
            {" "}
            Contando o vão{" "}
            <b className="font-mono font-semibold text-tinta">{vao}</b>.
          </>
        )}
        {!vao && contados === 0 && (
          <>
            {" "}
            Sem vão: o layout do porta-pallet ainda não fechou, então a
            contagem é por produto.
          </>
        )}
      </p>
    </div>
  );
}

/** O que deu errado no último bipe, na frase que a pessoa entende. */
function AvisoDoBipe({
  bipe,
  lido,
  detalhe,
}: {
  bipe: string;
  lido?: string;
  detalhe?: string;
}) {
  const frase: Record<string, string> = {
    vazio: "Nada foi lido. O leitor está focado no campo?",
    desconhecido: `Código ${lido ?? ""} não é de nenhum produto do catálogo.`,
    codigo_de_varios_skus: `Código ${lido ?? ""} está em mais de um produto — contar no errado é pior que não contar. Digite o código do SKU.`,
    sem_permissao: "Seu perfil não pode bipar nesta contagem.",
    inventario_ja_fechado: "Esta contagem já foi fechada.",
    inventario_ja_cancelado: "Esta contagem foi cancelada.",
    nenhum_bipe_para_desfazer: "Não há bipe para desfazer neste vão.",
    inventario_nao_esta_aberto: "Esta contagem não está aberta.",
    vao_tem_bipe:
      "Este vão já tem peça bipada — não dá para declarar vazio o que foi contado. Desfaça os bipes primeiro.",
    sku_nao_encontrado: "Produto não encontrado pelo código.",
    contagem_invalida: "Contagem inválida.",
  };

  return (
    <p className="border-b border-atencao-linha bg-atencao-bg px-4 py-3 text-[12.5px] leading-relaxed text-atencao">
      {frase[bipe] ??
        (bipe === "erro"
          ? `Falhou: ${detalhe ?? "sem detalhe"}`
          : "Não foi possível registrar o bipe.")}
    </p>
  );
}
