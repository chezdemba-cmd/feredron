# Sauvegardes & restauration (§28)

> Une sauvegarde non restaurable ne compte pas.

## Politique

- **Fréquence** : sauvegarde complète quotidienne de la base PostgreSQL +
  journalisation WAL / PITR si le fournisseur le propose.
- **Rétention** : 7 sauvegardes quotidiennes + 4 hebdomadaires + 3 mensuelles.
- **Chiffrement** : au repos (fournisseur) ; accès restreint.
- **Emplacement** : région distincte de la base primaire si possible.

## Sauvegarde automatisée

`.github/workflows/backup.yml` tourne chaque jour à 03:00 UTC
(`workflow_dispatch` disponible pour un déclenchement manuel) :

1. `pg_dump` 17 (image Docker officielle) du schéma `public` ;
2. **test de restauration automatique** dans une base PostgreSQL 17 éphémère
   (échec du workflow si aucune table / migration n'est restaurée) ;
3. **chiffrement GPG AES-256** du dump, suppression du fichier en clair ;
4. archivage du seul fichier `.dump.gpg` comme artefact GitHub Actions
   (rétention 35 jours — couvre les "7 quotidiennes" ; paliers hebdo/mensuel
   via les snapshots natifs du fournisseur, voir note ci-dessous).

> ⚠️ Sur un dépôt **public**, tout compte GitHub peut télécharger les
> artefacts. Le chiffrement est donc indispensable — et le dépôt devrait de
> toute façon être privé.

**Actions ponctuelles requises** (Settings → Secrets and variables → Actions) :

- `PROD_DATABASE_URL` : URL de la base de production. Sur Supabase, utiliser
  le **Session pooler** (port 5432, IPv4) — la connexion directe est IPv6
  (injoignable depuis les runners GitHub) et le pooler transaction (6543)
  ne convient pas à `pg_dump`. Les paramètres Prisma (`?schema=public`,
  `pgbouncer=true`…) sont retirés automatiquement.
- `BACKUP_ENCRYPTION_PASSPHRASE` : phrase de passe aléatoire ≥ 32 caractères,
  **conservée aussi hors GitHub** (gestionnaire de mots de passe) : sans
  elle, aucun dump n'est récupérable.

Sans ces secrets, le workflow échoue explicitement (pas d'échec silencieux).

Déchiffrer un dump téléchargé :

```bash
gpg --decrypt feredron_AAAA-MM-JJ_HHMMSS.dump.gpg > feredron.dump
pg_restore --clean --if-exists --no-owner --dbname="<RESTORE_DATABASE_URL>" feredron.dump
```

Si le fournisseur Postgres managé (Supabase/Neon) propose déjà des
sauvegardes/PITR automatiques natives, les considérer comme la ligne de
défense principale — ce workflow est une seconde copie indépendante, utile
en cas de problème côté fournisseur ou pour un export portable.

### Sauvegarde manuelle (ad hoc)

Commande directe via le script utilitaire :
```bash
npm run db:backup
```

Ou via Docker Compose (environnement VM / conteneur) :
```bash
docker compose -f compose.prod.yaml exec -T postgres pg_dump -U feredron -d feredron_prod -Fc > "backups/feredron-$(date +%F).dump"
```

## Test de restauration (à blanc — mensuel ou pré-production)

1. Provisionner une base vide `feredron_restore` (locale ou conteneur de test).
2. Restaurer le fichier dump :
   ```bash
   pg_restore --clean --if-exists --no-owner --dbname "$RESTORE_URL" backups/feredron-YYYY-MM-DD.dump
   ```
3. Valider l'état du schéma :
   ```bash
   DATABASE_URL=$RESTORE_URL npx prisma migrate status
   ```
   *(Doit afficher `Database schema is up to date!`)*
4. Lancer l'app contre la base restaurée et valider la sonde :
   `GET /api/readiness` → `200 OK` (`checks.database: true`, `checks.migrations: true`).
5. Contrôles de cohérence : quelques commandes (total = somme des lignes),
   `amountPaid` = Σ paiements CONFIRMED, comptes d'organisations.
6. Consigner la date et le résultat du test.

## Ce qui n'est PAS dans la base

- Fichiers audio WhatsApp : **non conservés** (téléchargés, transcrits, jetés).
- Secrets : dans le gestionnaire de secrets de la plateforme, pas dans la base.
