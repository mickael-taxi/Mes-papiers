const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const CATS = ["Amende","URSSAF","Impôts / TVA","Banque / crédit","Recouvrement / huissier","Assurance","Santé","Facture","Administration","Courrier divers"];
const S = (d: string) => ({ type: ["string", "null"], description: d });
const OUTIL = {
  name: "enregistrer_courrier",
  description: "Enregistre les informations lues sur le courrier.",
  input_schema: {
    type: "object",
    properties: {
      titre: { type: "string", description: "Titre court et clair, ex. « Amende stationnement 12/03 » ou « Relance TVA décembre »" },
      organisme: S("Expéditeur, ex. « ANTAI », « URSSAF Île-de-France », « SIE Paris 12 »"),
      categorie: { type: "string", enum: CATS },
      dossier_id: S("id du dossier choisi, ou null si vraiment incertain"),
      nouveau_dossier: S("Seulement si le courrier est adressé à une société (ou entreprise, association) qui n'a AUCUN dossier dans la liste : son nom court et propre, ex. « DVM Taxi ». Sinon null."),
      reference: S("N° principal du courrier : n° d'avis, de titre exécutoire, de dossier, de contrat ou de facture"),
      references: { type: "array", items: { type: "string" }, description: "TOUS les numéros de dette cités dans le courrier, recopiés exactement : n° d'avis, de titre exécutoire, d'amende, de facture… Pour un courrier qui regroupe plusieurs dettes (ATD, saisie administrative, mise en demeure groupée, échéancier), liste le numéro de CHAQUE dette du tableau." },
      montant: { type: ["number", "null"], description: "Montant total à payer en euros. Pour une amende : le montant normal, pas le minoré ni le majoré." },
      date_document: S("Date du courrier, format AAAA-MM-JJ"),
      echeance: S("Date limite pour payer, répondre ou contester, format AAAA-MM-JJ. Si « sous 45 jours », calcule-la depuis la date du courrier. null si aucune."),
      resume: { type: "string", description: "1 à 2 phrases très simples : de quoi il s'agit" },
      action: { type: "string", description: "1 à 2 phrases concrètes : ce qu'il doit faire et comment (où payer, qui appeler), avec les options (payer, contester, demander un délai)" },
      rien_a_faire: { type: "boolean", description: "true si c'est juste une information ou un justificatif à garder" },
    },
    required: ["titre", "categorie", "resume", "action", "rien_a_faire"],
  },
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const reply = (obj: unknown, status = 200) =>
    new Response(JSON.stringify(obj), { status, headers: { ...CORS, "Content-Type": "application/json" } });
  try {
    const key = Deno.env.get("ANTHROPIC_API_KEY");
    if (!key) return reply({ error: "Clé ANTHROPIC_API_KEY manquante" }, 500);
    let body;
    try { body = await req.json(); } catch { return reply({ error: "Photos mal reçues (envoi coupé), réessaie" }, 400); }
    const { pages = [], dossiers = [], today = "" } = body;
    if (!pages.length || pages.length > 12) return reply({ error: "Entre 1 et 12 pages" }, 400);
    const content: unknown[] = pages.map((p: { type: string; data: string }) =>
      p.type === "pdf"
        ? { type: "document", source: { type: "base64", media_type: "application/pdf", data: p.data } }
        : { type: "image", source: { type: "base64", media_type: "image/jpeg", data: p.data } });
    const liste = dossiers.map((d: { id: string; nom: string; type: string }) => `- id "${d.id}" : ${d.nom} (${d.type})`).join("\n");
    content.push({ type: "text", text:
`Tu aides un particulier français, chef de plusieurs petites sociétés, à traiter son courrier administratif.
Aujourd'hui nous sommes le ${today}. Lis ce courrier (toutes les pages ci-dessus forment UN seul courrier), puis appelle l'outil enregistrer_courrier.

Ses dossiers :
${liste}

Pour choisir le dossier :
- Courrier adressé à une société (nom de société, SIRET, EURL, SAS…) → le dossier de cette société (compare les noms).
- Santé (CPAM/Ameli, mutuelle, hôpital, médecin, labo) adressée à la personne → le dossier de type "sante".
- Sinon, courrier adressé à la personne (amendes comprises) → le dossier de type "perso".
- Courrier adressé à une société qui n'a pas de dossier → dossier_id null et "nouveau_dossier" = le nom de cette société.

Si le courrier regroupe plusieurs dettes (ATD, saisie, avis à tiers détenteur…), le montant est le total réclamé et "references" doit contenir le numéro de chaque dette listée.` });

    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({
        model: "claude-haiku-5-5", max_tokens: 2000,
        tools: [OUTIL], tool_choice: { type: "tool", name: "enregistrer_courrier" },
        messages: [{ role: "user", content }],
      }),
    });
    const j = await r.json();
    if (!r.ok) return reply({ error: "IA : " + (j?.error?.message || r.status) }, 502);
    const outil = (j.content || []).find((c: { type: string }) => c.type === "tool_use");
    if (!outil) return reply({ error: "IA sans réponse (" + j.stop_reason + ")" }, 502);
    return reply(outil.input);
  } catch (e) {
    return reply({ error: String(e) }, 500);
  }
});
