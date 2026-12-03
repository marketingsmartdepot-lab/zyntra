import { redirect } from "next/navigation";
import { Casca } from "@/components/casca";
import { criarClienteServidor } from "@/lib/supabase/server";
import { permissoesDeAgora } from "@/lib/permissoes";
import { FormularioNovo } from "./formulario";

export const metadata = { title: "Novo produto — ZYNTRA" };

export default async function PaginaNovoProduto() {
  const supabase = await criarClienteServidor();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/entrar?destino=/estoque/novo");
  const pode = await permissoesDeAgora();

  return (
    <Casca frente="estoque" email={user.email ?? "sem e-mail"}>
      {pode.has("mexer_estoque") || pode.has("mexer_catalogo") ? (
        <FormularioNovo />
      ) : (
        <p className="m-5 text-[13px] text-suave">Seu perfil não pode criar produto.</p>
      )}
    </Casca>
  );
}
