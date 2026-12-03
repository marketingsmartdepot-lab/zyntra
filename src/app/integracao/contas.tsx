import Link from "next/link";
import { permissoesDeAgora } from "@/lib/permissoes";
import { criarClienteServidor } from "@/lib/supabase/server";
import {
  alternarBaixaEstoque,
  alternarEmissao,
  definirEmpresaEmissora,
  retomarEmissao,
  definirImportarDesde,
  pausarImportacao,
} from "./contas-acoes";
import { conectarConta } from "./ml-acoes";
import { Botao } from "@/components/botao";

type Tom = "ok" | "atencao" | "critico" | "neutro";

const SITUACAO_FATURADOR: Record<string, { texto: string; tom: Tom }> = {
  nao_configurado: { texto: "Não configurado", tom: "critico" },
  em_teste: { texto: "Em teste", tom: "atencao" },
  ativo: { texto: "Ativo", tom: "ok" },
  pausado: { texto: "Pausado", tom: "critico" },
};

type LinhaConta = {
  id: string;
  apelido: string;
  ref_externa: string | null;
  situacao: string;
  entra_na_esteira: boolean;
  importar_desde: string | null;
  importacao_pausada_em: string | null;
  importacao_pausa_motivo: string | null;
  emissao_automatica: boolean;
  baixa_estoque_automatica: boolean;
  emissao_pausada_em: string | null;
  emissao_pausa_motivo: string | null;
  ultimo_erro: string | null;
  canais: { nome: string; entra_na_esteira: boolean } | null;
  /** O id cru, que o `select` precisa para marcar o que já está escolhido. */
  empresa_emissora_id: string | null;
  empresas: {
    razao_social: string;
    faturador_situacao: string;
  } | null;
  pools_estoque: { nome: string } | null;
};

export async function Contas({ falha, ml }: { falha?: string; ml?: string }) {
  const supabase = await criarClienteServidor();

  // Quem enxerga a Integração confere como está; quem pode mexer vê os
  // formulários. A trava de verdade está no banco — aqui é para a tela
  // não oferecer o que o banco vai recusar.
  const podeMexer = (await permissoesDeAgora()).has("mexer_integracao");

  const { data, error } = await supabase
    .from("contas")
    .select(
      `id, apelido, ref_externa, situacao, entra_na_esteira,
       importar_desde, importacao_pausada_em, importacao_pausa_motivo,
       emissao_automatica, baixa_estoque_automatica,
       emissao_pausada_em, emissao_pausa_motivo, ultimo_erro,
       canais ( nome, entra_na_esteira ),
       empresa_emissora_id,
       empresas:empresa_emissora_id ( razao_social, faturador_situacao ),
       pools_estoque:pool_estoque_id ( nome )`,
    )
    .order("apelido");

  const contas = (data ?? []) as unknown as LinhaConta[];

  // As emissoras que existem, para o select. Só as ativas: amarrar uma conta
  // a uma empresa desativada seria cadastrar um problema para daqui a um mês.
  const { data: emp } = await supabase
    .from("empresas")
    .select("id, nome_curto, razao_social, faturador_situacao")
    .eq("ativa", true)
    .order("nome_curto");

  const empresas = (emp ?? []) as Emissora[];

  if (error) {
    return (
      <Aviso
        titulo="Não foi possível ler as contas"
        texto={error.message}
        critico
      />
    );
  }

  if (contas.length === 0) {
    return (
      <>
        {ml && <ResultadoMl ml={ml} />}
        <Aviso
          titulo="Nenhuma conta conectada"
          texto="Cadastre o aplicativo do Mercado Livre acima e clique em Conectar uma conta. A conta entra com o apelido que ela tem no ML. A emissão do dia a dia é por API, sem ninguém abrir o painel — mas o Faturador precisa estar configurado naquele CNPJ antes, com certificado A1 e dados fiscais dos anúncios."
        />
      </>
    );
  }

  return (
    <div className="flex flex-col">
      {falha && <Resultado resultado={falha} />}
      {ml && <ResultadoMl ml={ml} />}

      <div className="overflow-x-auto">
      <table className="w-full border-collapse">
        <thead>
          <tr>
            {[
              "Conta",
              "Anúncios",
              "Canal",
              "Empresa emissora",
              "Estoque",
              "Faturador",
              "Emissão automática",
              "Baixa no Bling",
              "Esteira",
              "Entrada de pedidos",
              "Situação",
            ].map((c) => (
              <th
                key={c}
                className="whitespace-nowrap border-b border-linha px-3 py-3 text-left text-[10.5px] font-semibold uppercase tracking-[0.12em] text-suave"
              >
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {contas.map((c) => {
            const fora = c.canais?.entra_na_esteira === false;
            const faturador =
              SITUACAO_FATURADOR[c.empresas?.faturador_situacao ?? ""] ??
              SITUACAO_FATURADOR.nao_configurado;
            const pausada = Boolean(c.emissao_pausada_em);

            return (
              <tr key={c.id} className={fora ? "opacity-55" : undefined}>
                <Celula>
                  <span className="text-[12.5px] font-semibold">
                    {c.apelido}
                  </span>
                  {c.ref_externa && (
                    <div className="mt-[2px] font-mono text-[11px] text-suave">
                      {c.ref_externa}
                    </div>
                  )}
                </Celula>
                <Celula>
                  {c.canais?.nome?.startsWith("Mercado Livre") ? (
                    <Link
                      href={`/integracao/importacao/${c.id}`}
                      className="inline-block whitespace-nowrap rounded-lg border border-tinta bg-superficie px-3 py-[6px] text-[12px] font-semibold text-tinta no-underline"
                    >
                      Importação de anúncios
                    </Link>
                  ) : (
                    <span className="text-[11.5px] text-suave">—</span>
                  )}
                </Celula>
                <Celula>{c.canais?.nome ?? "—"}</Celula>
                <Celula>
                  <Emissora
                    conta={c}
                    empresas={empresas}
                    podeMexer={podeMexer}
                  />
                </Celula>
                <Celula>{c.pools_estoque?.nome ?? "—"}</Celula>
                <Celula>
                  {fora ? (
                    <span className="text-[11.5px] text-suave">
                      emissão automática do ML
                    </span>
                  ) : pausada ? (
                    <>
                      <Selo tom="critico">Pausado</Selo>
                      {c.emissao_pausa_motivo && (
                        <div className="mt-[2px] text-[11px] text-suave">
                          {c.emissao_pausa_motivo}
                        </div>
                      )}
                    </>
                  ) : (
                    <Selo tom={faturador.tom}>{faturador.texto}</Selo>
                  )}
                </Celula>
                <Celula>
                  {fora ? (
                    <span className="text-[11.5px] text-suave">
                      não se aplica
                    </span>
                  ) : (
                    <ChaveDaEmissao conta={c} pausada={pausada} podeMexer={podeMexer} />
                  )}
                </Celula>
                <Celula>
                  {fora ? (
                    <span className="text-[11.5px] text-suave">
                      não se aplica
                    </span>
                  ) : (
                    <ChaveDaBaixa conta={c} podeMexer={podeMexer} />
                  )}
                </Celula>
                <Celula>
                  {c.entra_na_esteira ? (
                    <Selo tom="ok">Sim</Selo>
                  ) : (
                    <Selo tom="neutro">Não</Selo>
                  )}
                </Celula>

                <Celula>
                  <EntradaDePedidos conta={c} podeMexer={podeMexer} />
                </Celula>

                <Celula>
                  {fora ? (
                    <span className="text-[11.5px] text-suave">
                      fora da esteira — a mercadoria está no galpão do ML
                    </span>
                  ) : c.situacao === "conectada" ? (
                    <Selo tom="ok">Conectada</Selo>
                  ) : (
                    <>
                      <Selo tom="critico">
                        {c.situacao === "erro" ? "Com erro" : "Desconectada"}
                      </Selo>
                      {c.ultimo_erro && (
                        <div className="mt-[2px] max-w-[30ch] text-[11px] leading-snug text-suave">
                          {c.ultimo_erro}
                        </div>
                      )}
                      {podeMexer && (
                        <form action={conectarConta} className="mt-[6px]">
                          <input type="hidden" name="conta" value={c.id} />
                          <Botao
                            trabalhando="Abrindo…"
                            className="rounded-lg border border-linha px-3 py-[6px] text-[12px] font-semibold"
                          >
                            Reconectar
                          </Botao>
                        </form>
                      )}
                    </>
                  )}
                </Celula>
              </tr>
            );
          })}
        </tbody>
      </table>
      </div>
    </div>
  );
}

/**
 * A chave da emissão de uma conta.
 *
 * Desligada é o estado seguro e é como toda conta nasce. Emitir nota é
 * irreversível, então ligar é uma decisão consciente, uma conta por vez.
 */
function ChaveDaEmissao({
  conta,
  pausada,
  podeMexer,
}: {
  conta: LinhaConta;
  pausada: boolean;
  /** Sem isto o estado aparece, o botão não. */
  podeMexer: boolean;
}) {
  const estado = conta.emissao_automatica ? (
    <Selo tom="ok">Ligada</Selo>
  ) : (
    <Selo tom="neutro">Desligada</Selo>
  );

  if (pausada) {
    return (
      <div>
        <Selo tom="critico">Pausada pelo disjuntor</Selo>
        {podeMexer && (
          <form action={retomarEmissao} className="mt-[6px]">
            <input type="hidden" name="conta" value={conta.id} />
            <button
              type="submit"
              className="rounded-lg border border-critico-linha px-3 py-[6px] text-[12px] font-semibold text-critico"
            >
              Retomar emissão
            </button>
          </form>
        )}
        <p className="m-0 mt-[5px] max-w-[30ch] text-[11px] text-suave">
          Conserte a causa antes. Retomar sem consertar faz a conta pausar de
          novo em minutos.
        </p>
      </div>
    );
  }

  // Quem só enxerga a Integração vê como a conta está, e nada mais. O selo
  // sozinho é a informação; o botão é a ação.
  if (!podeMexer) return estado;

  return (
    <form action={alternarEmissao} className="flex items-center gap-2">
      <input type="hidden" name="conta" value={conta.id} />
      <input
        type="hidden"
        name="ligar"
        value={conta.emissao_automatica ? "0" : "1"}
      />
      {estado}
      {conta.emissao_automatica ? (
        <button
          type="submit"
          className="rounded-lg border border-linha px-3 py-[6px] text-[12px] font-semibold text-suave"
        >
          Desligar
        </button>
      ) : (
        <button
          type="submit"
          className="rounded-lg bg-tinta px-3 py-[6px] text-[12px] font-semibold text-white"
        >
          Ligar
        </button>
      )}
    </form>
  );
}

/**
 * A chave da baixa de estoque no Bling, por conta.
 *
 * Por conta e não geral porque o corte da Lexos é conta por conta. Com uma
 * chave só, ligar causaria baixa dupla em toda conta que ainda não migrou: a
 * Lexos mandando o pedido e o ZYNTRA mandando a saída da mesma peça.
 *
 * O aviso embaixo é o que importa na hora de clicar — é um movimento de
 * estoque de verdade no Bling de produção, e errado se corrige na mão lá
 * dentro.
 */
function ChaveDaBaixa({
  conta,
  podeMexer,
}: {
  conta: LinhaConta;
  podeMexer: boolean;
}) {
  const ligada = conta.baixa_estoque_automatica;

  const estado = ligada ? (
    <Selo tom="ok">Ligada</Selo>
  ) : (
    <Selo tom="neutro">Desligada</Selo>
  );

  if (!podeMexer) return estado;

  return (
    <div>
      <form action={alternarBaixaEstoque} className="flex items-center gap-2">
        <input type="hidden" name="conta" value={conta.id} />
        <input type="hidden" name="ligar" value={ligada ? "0" : "1"} />
        {estado}
        <button
          type="submit"
          className={
            ligada
              ? "rounded-lg border border-linha px-3 py-[6px] text-[12px] font-semibold text-suave"
              : "rounded-lg bg-tinta px-3 py-[6px] text-[12px] font-semibold text-white"
          }
        >
          {ligada ? "Desligar" : "Ligar"}
        </button>
      </form>
      {!ligada && (
        <p className="m-0 mt-[5px] max-w-[32ch] text-[11px] text-suave">
          Ligue só depois que a Lexos parar de mandar os pedidos desta conta.
          Os dois juntos baixam a mesma peça duas vezes.
        </p>
      )}
    </div>
  );
}

export function Resultado({ resultado }: { resultado: string }) {
  const bom = [
    "baixa_ligada",
    "baixa_desligada",
    "emissao_ligada",
    "emissao_desligada",
    "emissao_retomada",
    "emissora_definida",
    "emissora_removida",
    "corte_salvo",
    "entrada_pausada",
    "entrada_religada",
  ];
  const texto: Record<string, string> = {
    baixa_ligada:
      "Baixa no Bling ligada nesta conta. Vale para as vendas que chegarem agora — as que já entraram a Lexos baixou. Confirme que a Lexos parou de mandar os pedidos DESTA conta.",
    baixa_desligada:
      "Baixa no Bling desligada nesta conta. O que estava na fila dela também para.",
    corte_salvo:
      "Data de corte salva. Pedido criado antes dela não entra — e os que já entraram continuam onde estão.",
    entrada_pausada:
      "Esta conta parou de trazer pedidos. Ela segue conectada: nada precisa ser refeito para religar.",
    entrada_religada:
      "Voltou a trazer pedidos. Os que foram criados durante a pausa entram nas próximas varreduras.",
    emissora_definida:
      "Emissora definida. É ela que decide por qual empresa esta conta fatura.",
    emissora_removida:
      "Emissora removida. Sem emissora esta conta não fatura — os pedidos param em Aberto.",
    emissao_ligada:
      "Emissão automática ligada nesta conta. Acompanhe as primeiras notas antes de ligar a próxima.",
    emissao_desligada: "Emissão automática desligada nesta conta.",
    emissao_retomada:
      "Emissão retomada. Se a causa não foi resolvida, o disjuntor pausa de novo.",
    nao_estava_pausada: "Esta conta não estava pausada.",
    sem_permissao: "Só líder ou administrador faz isso.",
    erro: "Não foi possível concluir.",
  };

  const ok = bom.includes(resultado);

  return (
    <p
      role="status"
      className={`m-0 border-b px-5 py-[10px] text-[12.5px] font-semibold ${
        ok
          ? "border-ok-linha bg-ok-bg text-ok"
          : "border-critico-linha bg-critico-bg text-critico"
      }`}
    >
      {texto[resultado] ?? texto.erro}
    </p>
  );
}

function Aviso({
  titulo,
  texto,
  critico,
}: {
  titulo: string;
  texto: string;
  critico?: boolean;
}) {
  return (
    <div className="flex h-full items-center justify-center px-6 py-20">
      <div className="max-w-[56ch] text-center">
        <h2
          className={`text-[20px] font-bold tracking-[-0.02em] ${critico ? "text-critico" : ""}`}
        >
          {titulo}
        </h2>
        <p className="mt-3 text-[14px] leading-relaxed text-suave">{texto}</p>
      </div>
    </div>
  );
}

function Celula({ children }: { children: React.ReactNode }) {
  return (
    <td className="border-b border-linha-suave px-3 py-[10px] align-middle text-[12.5px]">
      {children}
    </td>
  );
}

function Selo({ tom, children }: { tom: Tom; children: React.ReactNode }) {
  const estilo =
    tom === "ok"
      ? "bg-ok-bg text-ok border-ok-linha"
      : tom === "atencao"
        ? "bg-atencao-bg text-atencao border-atencao-linha"
        : tom === "critico"
          ? "bg-critico-bg text-critico border-critico-linha"
          : "border-linha text-suave";

  return (
    <span
      className={`inline-flex items-center rounded-full border px-[9px] py-[3px] text-[11.5px] font-semibold ${estilo}`}
    >
      {children}
    </span>
  );
}

/**
 * O que aconteceu na volta do Mercado Livre.
 *
 * Cada motivo aqui corresponde a uma recusa que a API do ML realmente devolve,
 * traduzida para o que a pessoa tem de fazer. "Deu erro" não ajuda ninguém às
 * seis da tarde com o galpão esperando.
 */
export function ResultadoMl({ ml }: { ml: string }) {
  const bons: Record<string, string> = {
    ok: "Conta conectada.",
    app_salvo: "Credenciais do aplicativo guardadas.",
  };

  const ruins: Record<string, string> = {
    recusado_no_ml: "Você cancelou a autorização no Mercado Livre.",
    retorno_incompleto: "O Mercado Livre voltou sem o código. Tente de novo.",
    estado_invalido:
      "Este retorno já foi usado ou passou dos 10 minutos. Comece de novo em Conectar uma conta.",
    codigo_expirado:
      "O código de autorização venceu ou já tinha sido usado. Comece de novo — não atualize a página do retorno.",
    credencial_do_app_errada:
      "O Mercado Livre não reconheceu o Client ID ou o Client Secret. Confira os dois no DevCenter.",
    conta_do_ml_diferente:
      "Você entrou em outra conta do Mercado Livre. Saia do ML, entre na conta certa e reconecte.",
    aplicacao_nao_configurada:
      "Cadastre o Client ID e o Client Secret do aplicativo antes de conectar contas.",
    sem_redirect_uri: "Falta a URL de redirecionamento no aplicativo.",
    redirect_invalido: "A URL de redirecionamento precisa começar com https.",
    faltou_credencial: "Client ID e Client Secret são obrigatórios.",
    conta_nao_encontrada: "Essa conta já não existe.",
    canal_inexistente: "O canal Mercado Livre não está cadastrado.",
    resposta_incompleta: "O Mercado Livre respondeu sem token. Tente de novo.",
    rede: "Não foi possível falar com o Mercado Livre agora.",
    so_admin: "Só um administrador conecta contas.",
  };

  const bom = bons[ml];

  return (
    <p
      className={`m-5 mb-0 rounded-[9px] border px-4 py-3 text-[13px] font-semibold ${
        bom
          ? "border-[var(--color-ok)] bg-[var(--color-ok-bg)] text-[var(--color-ok)]"
          : "border-critico-linha bg-critico-bg text-critico"
      }`}
    >
      {bom ?? ruins[ml] ?? "Não foi possível concluir."}
    </p>
  );
}

type Emissora = {
  id: string;
  nome_curto: string;
  razao_social: string;
  faturador_situacao: string;
};

/**
 * Qual empresa emite a nota desta conta.
 *
 * Esta era a amarração que faltava: dava para criar a empresa em Cadastros e
 * dava para ver qual estava amarrada, mas nenhuma tela gravava a amarração.
 * Sem ela `solicitar_nota` recusa tudo com `faturador_nao_configurado`.
 *
 * O select já diz o que vem junto da escolha — a série e se o Faturador
 * daquele CNPJ está ativo — porque é a série que não pode colidir com número
 * que a Lexos já usou, e é o Faturador ativo que o diagnóstico exige para
 * deixar o pedido seguir.
 */
function Emissora({
  conta,
  empresas,
  podeMexer,
}: {
  conta: LinhaConta;
  empresas: Emissora[];
  podeMexer: boolean;
}) {
  const atual = conta.empresas?.razao_social ?? null;

  if (!podeMexer) {
    return <span className="text-[12.5px]">{atual ?? "—"}</span>;
  }

  if (empresas.length === 0) {
    return (
      <span className="text-[11.5px] text-suave">
        Cadastre uma empresa emissora em Cadastros primeiro.
      </span>
    );
  }

  return (
    <form action={definirEmpresaEmissora} className="flex flex-col gap-1">
      <input type="hidden" name="conta" value={conta.id} />
      <select
        name="empresa"
        defaultValue={conta.empresa_emissora_id ?? ""}
        className="max-w-[200px] rounded-md border border-linha bg-superficie px-2 py-[5px] text-[12px]"
      >
        <option value="">— sem emissora —</option>
        {empresas.map((e) => (
          <option key={e.id} value={e.id}>
            {e.nome_curto}
            {e.faturador_situacao === "ativo" ? "" : " · faturador inativo"}
          </option>
        ))}
      </select>
      <button
        type="submit"
        className="self-start text-[11px] font-semibold text-suave underline underline-offset-2"
      >
        Salvar emissora
      </button>
    </form>
  );
}


/**
 * Quando os pedidos desta conta começam a cair, e como parar.
 *
 * Duas datas com papéis diferentes, e a distinção importa:
 *
 *   `importar_desde` é o CHÃO, escolhido por gente. Nunca entra pedido criado
 *   antes dele. Ao conectar, vira a hora da conexão — conta nova não traz
 *   histórico, que foi o medo da Daniele ao ligar a SMARTDEPOT.
 *
 *   `varrido_ate` é a marca d'água da máquina e não aparece aqui de
 *   propósito: é detalhe de funcionamento, e mostrar duas datas parecidas na
 *   mesma célula faria alguém editar a errada.
 *
 * Pausar não desconecta: o token continua valendo e nada precisa ser refeito
 * depois. E ao voltar, a marca d'água recua até o momento da pausa, então os
 * pedidos do período entram — sem isso, pausar seria perder venda em silêncio.
 */
function EntradaDePedidos({
  conta,
  podeMexer,
}: {
  conta: LinhaConta;
  podeMexer: boolean;
}) {
  const pausada = Boolean(conta.importacao_pausada_em);

  const dia = (iso: string | null) =>
    iso
      ? new Date(iso).toLocaleString("pt-BR", {
          dateStyle: "short",
          timeStyle: "short",
          timeZone: "America/Sao_Paulo",
        })
      : null;

  return (
    <div className="flex min-w-[220px] flex-col gap-[6px]">
      {pausada ? (
        <>
          <Selo tom="critico">Pausada</Selo>
          <span className="text-[11px] leading-snug text-suave">
            desde {dia(conta.importacao_pausada_em)}
            {conta.importacao_pausa_motivo && ` · ${conta.importacao_pausa_motivo}`}
          </span>
          {podeMexer && (
            <form action={pausarImportacao.bind(null, false)}>
              <input type="hidden" name="conta" value={conta.id} />
              <Botao
                trabalhando="Religando…"
                className="rounded-lg border border-linha px-[10px] py-[5px] text-[12px] font-semibold"
              >
                Voltar a trazer pedidos
              </Botao>
            </form>
          )}
        </>
      ) : (
        <>
          <span className="text-[11.5px] text-suave">
            {conta.importar_desde
              ? `desde ${dia(conta.importar_desde)}`
              : "desde sempre"}
          </span>

          {podeMexer && (
            <>
              <form
                action={definirImportarDesde}
                className="flex items-center gap-[5px]"
              >
                <input type="hidden" name="conta" value={conta.id} />
                <label htmlFor={`desde-${conta.id}`} className="sr-only">
                  A partir de quando trazer pedidos de {conta.apelido}
                </label>
                <input
                  id={`desde-${conta.id}`}
                  type="date"
                  name="desde"
                  defaultValue={conta.importar_desde?.slice(0, 10) ?? ""}
                  className="rounded-lg border border-linha bg-superficie px-2 py-[5px] text-[12px]"
                />
                <Botao
                  trabalhando="…"
                  className="rounded-lg border border-linha px-[9px] py-[5px] text-[12px] font-semibold"
                >
                  OK
                </Botao>
              </form>

              <form
                action={pausarImportacao.bind(null, true)}
                className="flex items-center gap-[5px]"
              >
                <input type="hidden" name="conta" value={conta.id} />
                <input
                  name="motivo"
                  placeholder="motivo da pausa"
                  aria-label={`Motivo para pausar os pedidos de ${conta.apelido}`}
                  className="w-[130px] rounded-lg border border-linha bg-superficie px-2 py-[5px] text-[12px]"
                />
                <Botao
                  trabalhando="Pausando…"
                  className="rounded-lg border border-critico-linha px-[9px] py-[5px] text-[12px] font-semibold text-critico"
                >
                  Pausar
                </Botao>
              </form>
            </>
          )}
        </>
      )}
    </div>
  );
}
