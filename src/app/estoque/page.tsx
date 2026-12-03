import { redirect } from "next/navigation";
import Link from "next/link";
import { Casca } from "@/components/casca";
import { Barra, Indicador } from "@/components/barra";
import { criarClienteServidor } from "@/lib/supabase/server";
import { permissoesDeAgora } from "@/lib/permissoes";
import { abrirContagem } from "./acoes";
import { Saldo } from "./saldo";
import { Contagens } from "./contagens";
import { Movimentos } from "./movimentos";

export const metadata = { title: "Estoque — ZYNTRA" };

/**
 * O Estoque: o que eu tenho e por quê.
 *
 * Frente própria, ao lado de Expedição. Não é Catálogo — catálogo é o que
 * existe de produto; estoque é quanto tem de cada um, e isso muda todo dia.
 *
 * Três abas, e cada uma responde uma pergunta diferente:
 *
 *   Saldo      quanto tem de cada SKU, agora
 *   Contagens  o que foi contado, e o que está sendo contado
 *   Movimentos tudo que já mexeu no estoque, na ordem em que aconteceu
 *
 * A entrada de mercadoria NÃO mora aqui, por decisão dela em 02/12: quem
 * recebe está de pé na doca com o palete, e trabalha no WMS. A tela é de lá;
 * o movimento que ela produz cai nesta mesma razão.
 */
export default async function PaginaEstoque({
  searchParams,
}: {
  searchParams: Promise<{
    aba?: string;
    busca?: string;
    sku?: string;
    pagina?: string;
    falha?: string;
    fechada?: string;
  }>;
}) {
  const supabase = await criarClienteServidor();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/entrar?destino=/estoque");

  const p = await searchParams;
  const aba = p.aba ?? "saldo";
  const pode = await permissoesDeAgora();
  const podeLancar = pode.has("mexer_estoque");

  const [{ data: emAberto }, { count: movimentos }, { count: skus }] =
    await Promise.all([
      supabase
        .from("inventarios")
        .select("id, rotulo, aberto_em")
        .eq("situacao", "aberto")
        .order("aberto_em", { ascending: false })
        .limit(1)
        .maybeSingle(),
      supabase
        .from("estoque_movimentos")
        .select("id", { count: "exact", head: true }),
      supabase.from("skus").select("id", { count: "exact", head: true }).eq("ativo", true),
    ]);

  const contagemAberta = (emAberto ?? null) as {
    id: string;
    rotulo: string | null;
    aberto_em: string;
  } | null;

  const linha = (chave: string, rotulo: string, contagem: number | null) => ({
    chave,
    href: `/estoque${chave === "saldo" ? "" : `?aba=${chave}`}`,
    rotulo,
    contagem,
    ativa: aba === chave,
  });

  return (
    <Casca frente="estoque" email={user.email ?? "sem e-mail"}>
      <Barra
        rotulo="Abas do estoque"
        abas={[
          linha("saldo", "Saldo", skus ?? 0),
          linha("contagem", "Contagens", contagemAberta ? 1 : null),
          linha("movimentos", "Movimentos", movimentos ?? 0),
        ]}
        explicacao={
          aba === "saldo"
            ? "Quantidade apenas, sem custo. O saldo não é um número guardado: é a soma dos movimentos."
            : aba === "contagem"
              ? "Uma peça, um bipe. Quem conta informa; fechar a contagem é o ato que lança os ajustes."
              : "A razão do estoque, na ordem em que aconteceu. Nada aqui se apaga nem se corrige por cima."
        }
        direita={
          movimentos === 0 ? (
            <Indicador valor="razão vazia" tom="critico" />
          ) : undefined
        }
      />

      <div className="flex flex-1 flex-col bg-superficie">
        {/* A razão vazia não é defeito, é o estado de hoje — e a tela precisa
            dizer isso, senão alguém abre, vê 1.494 zeros e acha que quebrou.
            Mesma regra da aba Aberto da Expedição. */}
        {movimentos === 0 && (
          <div className="border-b border-atencao-linha bg-atencao-bg px-5 py-3 text-[12.5px] leading-relaxed text-atencao">
            <b className="font-semibold">O estoque entra na virada.</b> Hoje
            quem dá baixa é o Bling, por decisão sua — este saldo nasce na
            primeira contagem. Até lá, zero aqui é a verdade, não falta de
            dado.
          </div>
        )}

        {p.falha && (
          <div className="border-b border-critico-linha bg-critico-bg px-5 py-3 text-[12.5px] font-semibold text-critico">
            {p.falha === "sem_permissao"
              ? "Seu perfil não pode abrir nem fechar contagem."
              : p.falha === "ja_existe_inventario_aberto"
                ? "Já existe uma contagem aberta. Duas ao mesmo tempo disputariam o mesmo saldo."
                : p.falha === "sem_pool_de_estoque"
                  ? "Não há galpão cadastrado para contar."
                  : p.falha.startsWith("erro:")
                    ? `Falhou: ${p.falha.slice(5)}`
                    : "Não foi possível concluir."}
          </div>
        )}

        {p.fechada && <Fechada resultado={p.fechada} />}

        {aba === "contagem" ? (
          <Contagens
            aberta={contagemAberta}
            podeLancar={podeLancar}
            abrir={abrirContagem}
          />
        ) : aba === "movimentos" ? (
          <Movimentos />
        ) : (
          <Saldo busca={p.busca} pagina={p.pagina} podeLancar={podeLancar} />
        )}
      </div>
    </Casca>
  );
}

/**
 * O resultado de uma contagem fechada.
 *
 * Diz quantos SKUs ficaram de fora e por quê, porque "fechou" sem esse número
 * esconde justamente o caso que precisa de ação: SKU que não bateu cheio.
 */
function Fechada({ resultado }: { resultado: string }) {
  const [ajustes, vaos, completos, incompletos] = resultado
    .split("_")
    .map((n) => Number(n) || 0);

  return (
    <div className="border-b border-ok-linha bg-ok-bg px-5 py-3 text-[12.5px] leading-relaxed text-ok">
      <b className="font-semibold">Contagem fechada.</b> {vaos}{" "}
      {vaos === 1 ? "vão contado" : "vãos contados"}, {ajustes}{" "}
      {ajustes === 1 ? "ajuste lançado" : "ajustes lançados"} na razão.
      {incompletos > 0 && (
        <>
          {" "}
          <b className="font-semibold">
            {incompletos} {incompletos === 1 ? "SKU não foi ajustado" : "SKUs não foram ajustados"}
          </b>{" "}
          porque não bateram cheio — tinham peça em vão que ninguém contou.
          Ajustar assim apagaria da razão o que está no vão que ficou de fora.
        </>
      )}
      {incompletos === 0 && completos > 0 && " Todos os SKUs bateram cheio."}{" "}
      <Link href="/estoque?aba=movimentos" className="underline">
        ver os movimentos
      </Link>
    </div>
  );
}
