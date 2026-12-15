// Fonction « lire-courrier » : lit un courrier scanné avec Claude et renvoie les infos utiles.
// La clé ANTHROPIC_API_KEY est rangée dans les secrets Supabase, jamais dans l'appli.
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const CATS = ["Amende","URSSAF","Impôts / TVA","Banque / crédit","Recouvrement / huissier","Assurance","Santé","Facture","Administration","Courrier divers"];

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const reply = (obj: unknown, status = 200) =>
    new Response(JSON.stringify(obj), { status, headers: { ...CORS, "Content-Type": "application/json" } });
  try {
    const key = Deno.env.get("ANTHROPIC_API_KEY");
    if (!key) return reply({ error: "Clé ANTHROPIC_API_KEY manquante" }, 500);
    const { pages = [], dossiers = [], today = "" } = await req.json();
    if (!pages.length || pages.length > 12) return reply({ error: "Entre 1 et 12 pages" }, 400);

    const content: unknown[] = pages.map((p: { type: string; data: string }) =>
      p.type === "pdf"
        ? { type: "document", source: { type: "base64", media_type: "application/pdf", data: p.data } }
        : { type: "image", source: { type: "base64", media_type: "image/jpeg", data: p.data } });

    const liste = dossiers.map((d: { id: string; nom: string; type: string }) => `- id "${d.id}" : ${d.nom} (${d.type})`).join("\n");
    content.push({ type: "text", text:
`Tu aides un particulier français, chef de plusieurs petites sociétés, à traiter son courrier administratif.
Aujourd'hui nous sommes le ${today}. Lis ce courrier (toutes les pages ci-dessus forment UN seul courrier).

Ses dossiers :
${liste}

Règles pour choisir le dossier :
- Courrier adressé à une société (nom de société, SIRET, EURL, SAS…) → le dossier de cette société (compare les noms).
- Santé (CPAM/Ameli, mutuelle, hôpital, médecin, labo) adressée à la personne → le dossier de type "sante".
- Sinon, courrier adressé à la personne → le dossier de type "perso".
- Si tu hésites vraiment, mets null.

Réponds UNIQUEMENT avec un objet JSON, sans texte autour :
{
 "titre": "titre court et clair, ex. « Amende stationnement 12/03 » ou « Relance TVA décembre »",
 "organisme": "expéditeur, ex. « ANTAI », « URSSAF Île-de-France », « SIE Paris 12 »",
 "categorie": une valeur parmi ${JSON.stringify(CATS)},
 "dossier_id": "id du dossier choisi ou null",
 "reference": "n° d'avis, de dossier, de contrat ou de facture le plus utile, ou null",
 "montant": nombre en euros à payer (montant total réclamé ; pour une amende, le montant normal, pas le minoré ni le majoré), ou null,
 "date_document": "AAAA-MM-JJ" ou null,
 "echeance": "AAAA-MM-JJ" date limite pour payer, répondre ou contester. Si le courrier dit « sous 45 jours », calcule-la à partir de la date du courrier. null s'il n'y a aucune date limite,
 "resume": "1 à 2 phrases très simples : de quoi il s'agit",
 "action": "1 à 2 phrases concrètes : ce qu'il doit faire et comment (où payer, qui appeler), avec les options possibles (payer, contester, demander un délai)",
 "rien_a_faire": true si c'est juste une information ou un justificatif à garder, sinon false
}` });

    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({ model: "claude-haiku-5-5", max_tokens: 1200, messages: [{ role: "user", content }] }),
    });
    const j = await r.json();
    if (!r.ok) return reply({ error: j?.error?.message || "Erreur IA" }, 502);
    const text: string = (j.content || []).map((c: { text?: string }) => c.text || "").join("");
    const out = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
    return reply(out);
  } catch (e) {
    return reply({ error: String(e) }, 500);
  }
});
