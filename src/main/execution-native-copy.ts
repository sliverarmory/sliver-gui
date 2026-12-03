import type { ApplicationLanguage } from "../shared/application-settings-contracts.js";
import type { ExecutionArtifactRole } from "../shared/execution-contracts.js";

const titles = {
  assembly: ["Choose a .NET assembly", ".NET-Assembly auswählen", "Elegir un ensamblado .NET", "Choisir un assembly .NET", ".NET アセンブリを選択", "Escolher um assembly .NET", "Вибрати збірку .NET"],
  shellcode: ["Choose raw shellcode", "Rohen Shellcode auswählen", "Elegir shellcode sin procesar", "Choisir du shellcode brut", "生のシェルコードを選択", "Escolher shellcode bruto", "Вибрати необроблений шелкод"],
  "shared-library": ["Choose a shared library", "Gemeinsame Bibliothek auswählen", "Elegir una biblioteca compartida", "Choisir une bibliothèque partagée", "共有ライブラリを選択", "Escolher uma biblioteca compartilhada", "Вибрати спільну бібліотеку"],
  "reflective-dll": ["Choose a reflective DLL", "Reflektive DLL auswählen", "Elegir una DLL reflectiva", "Choisir une DLL réfléchie", "リフレクティブ DLL を選択", "Escolher uma DLL reflexiva", "Вибрати рефлективну DLL"],
  "service-executable": ["Choose a Windows service executable", "Ausführbare Datei für Windows-Dienst auswählen", "Elegir un ejecutable de servicio de Windows", "Choisir un exécutable de service Windows", "Windows サービスの実行ファイルを選択", "Escolher um executável de serviço do Windows", "Вибрати виконуваний файл служби Windows"],
  "ssh-private-key": ["Choose an SSH private key", "SSH-Privatschlüssel auswählen", "Elegir una clave privada SSH", "Choisir une clé privée SSH", "SSH 秘密鍵を選択", "Escolher uma chave privada SSH", "Вибрати приватний ключ SSH"],
  "kerberos-keytab": ["Choose a Kerberos keytab", "Kerberos-Keytab auswählen", "Elegir un archivo keytab de Kerberos", "Choisir un fichier keytab Kerberos", "Kerberos キータブを選択", "Escolher um keytab Kerberos", "Вибрати keytab Kerberos"],
  "hijack-reference-dll": ["Choose the reference DLL", "Referenz-DLL auswählen", "Elegir la DLL de referencia", "Choisir la DLL de référence", "参照 DLL を選択", "Escolher a DLL de referência", "Вибрати еталонну DLL"],
  "hijack-target-dll": ["Choose the replacement DLL", "Ersatz-DLL auswählen", "Elegir la DLL de reemplazo", "Choisir la DLL de remplacement", "置換用 DLL を選択", "Escolher a DLL de substituição", "Вибрати DLL для заміни"],
} as const satisfies Record<ExecutionArtifactRole, readonly [string, string, string, string, string, string, string]>;

const index = { en: 0, de: 1, es: 2, fr: 3, ja: 4, "pt-BR": 5, uk: 6 } as const satisfies Record<ApplicationLanguage, number>;

export function executionNativeFileTitle(language: string, role: ExecutionArtifactRole): string {
  const offset = Object.hasOwn(index, language) ? index[language as ApplicationLanguage] : index.en;
  return titles[role][offset];
}
