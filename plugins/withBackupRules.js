// Backup automático do Android (Google). Só o banco de notas entra na nuvem:
//  - SQLite/ (filesDir/SQLite, onde o expo-sqlite guarda notas.db)  -> entra
//  - whisper-models/ (centenas de MB; estouraria o limite de ~25 MB) -> fica de fora
//  - chave da API (SharedPreferences do expo-secure-store)          -> fica de fora
// Como existe <include>, tudo que não está listado é excluído.
const fs = require('fs');
const path = require('path');
const { withAndroidManifest, withDangerousMod } = require('expo/config-plugins');

const FULL_NAME = 'katynotes_backup_rules';
const EXTRACTION_NAME = 'katynotes_data_extraction_rules';

const FULL_XML = `<?xml version="1.0" encoding="utf-8"?>
<full-backup-content>
    <include domain="file" path="SQLite/" />
    <exclude domain="file" path="SQLite/notas.db-shm" />
</full-backup-content>
`;

const EXTRACTION_XML = `<?xml version="1.0" encoding="utf-8"?>
<data-extraction-rules>
    <cloud-backup>
        <include domain="file" path="SQLite/" />
        <exclude domain="file" path="SQLite/notas.db-shm" />
    </cloud-backup>
    <device-transfer>
        <include domain="file" path="SQLite/" />
        <exclude domain="file" path="SQLite/notas.db-shm" />
    </device-transfer>
</data-extraction-rules>
`;

module.exports = function withBackupRules(config) {
  config = withAndroidManifest(config, (cfg) => {
    const app = cfg.modResults.manifest.application[0];
    app.$['android:allowBackup'] = 'true';
    app.$['android:fullBackupContent'] = `@xml/${FULL_NAME}`;
    app.$['android:dataExtractionRules'] = `@xml/${EXTRACTION_NAME}`;
    return cfg;
  });
  return withDangerousMod(config, [
    'android',
    async (cfg) => {
      const dir = path.join(cfg.modRequest.platformProjectRoot, 'app/src/main/res/xml');
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, `${FULL_NAME}.xml`), FULL_XML);
      fs.writeFileSync(path.join(dir, `${EXTRACTION_NAME}.xml`), EXTRACTION_XML);
      return cfg;
    },
  ]);
};
