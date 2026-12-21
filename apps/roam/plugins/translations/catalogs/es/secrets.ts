// Spanish catalog for pi.secrets.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/secrets";

export const catalog = {
	namespace: "pi.secrets",
	locale: "es",
	messages: {
		itemMissing: "El valor guardado ya no está disponible.",
		itemUnreadable: "El valor guardado ya no se puede leer.",
		keyMissing: "El valor guardado ya no se puede descifrar.",
		accessDenied: "No tienes acceso a este valor guardado.",
		vaultFailed: "No se pudo acceder al valor guardado. Vuelve a intentarlo.",
		recoveryKeyWrong: "Esa clave no abre las credenciales de esta copia de seguridad.",
		noRecoveryKey:
			"Las credenciales de este Pi se guardan en un almacén con su propia clave: no hay ninguna clave de recuperación que mostrar.",
		recoveryKey: "Clave de recuperación",
		recoveryKeyShow: "Mostrar",
		recoveryKeyWhy:
			"Tus credenciales se cifran con esta clave, que nunca está en una copia de seguridad. Guárdala en un lugar seguro: la necesitarás al restaurar este Pi para recuperar tus credenciales.",
		recoveryKeyCopy: "Copiar",
		recoveryKeyCopied: "Copiado",
		vault: "Almacén",
		inventory: "Secretos guardados",
		thing: "Elemento",
		kind: "Tipo",
		account: "Cuenta",
		settings: "Ajustes",
		openThingSettings: (name: string) => `Abrir los ajustes de ${name}`,
		noSecrets: "Aún no hay secretos guardados",
		noSecretsDetail: "Las credenciales aparecen aquí cuando un complemento las guarda.",
		inventoryLoading: "Cargando secretos guardados…",
		inventoryFailed: "No se pudieron listar los secretos guardados.",
		currentVault: "Almacén actual",
		fileVault: "Almacén en archivo",
		macKeychainVault: "Llavero de macOS",
		macKeychainPrompt: "Si macOS pide acceso, responde en el Mac donde se ejecuta Pi.",
		macKeychainUnavailable: "Este servidor no puede leer el Llavero de macOS que guarda la clave de este almacén.",
		restoreNeedsFileVault:
			"Termina cualquier cambio de almacén y cambia este Pi a Almacén en archivo antes de restaurar una copia de seguridad.",
		vaultUnavailable: "El almacén actual no está disponible.",
		vaultLoading: "Cargando los ajustes del almacén…",
		vaultChanged: "El almacén cambió en otra ventana. Revisa el almacén actual y vuelve a intentarlo.",
		vaultPluginHelp: "Crea un complemento de almacén compatible y recarga este Pi para verlo aquí.",
		vaultChangeNotice: (destination: string) =>
			`Pi creará una clave nueva en ${destination} y volverá a cifrar todos los secretos guardados. Conserva la clave antigua para las copias de seguridad existentes.`,
		keychainChangeNotice: (destination: string) =>
			`Pi creará una clave nueva en ${destination} y volverá a cifrar todos los secretos guardados. Conserva la clave antigua para las copias de seguridad existentes y el elemento del Llavero para futuras restauraciones.`,
		migrateQuestion: "¿Migrar el almacén?",
		rotateQuestion: "¿Rotar la clave?",
		migrate: "Migrar almacén",
		rotate: "Rotar clave",
		resumeMigration: "Reanudar migración",
		cancelMigration: "Cancelar migración",
		migrationPreparing: "Un cambio de almacén está esperando para efectuarse. Reanúdalo o cancélalo aquí.",
		migrationTransferring:
			"Un cambio de almacén pasó al almacén nuevo antes de terminar. Reanúdalo para volver a cifrar los secretos restantes.",
		migrationWorking: "Actualizando el almacenamiento de claves…",
		migrationFailed: "No se pudo completar el cambio de almacén. Revisa el almacén actual y vuelve a intentarlo.",
		migrationComplete: "Migración completada",
		keyRotated: "Clave rotada",
		newVaultKey: (vault: string) => `${vault} guarda ahora la nueva clave de cifrado.`,
		saveNewKey: "Guarda tu nueva clave de recuperación",
		newKeyWarning:
			"Cualquiera que tenga esta clave y tu copia de seguridad puede descifrar tus secretos guardados. Guárdala por separado antes de cerrar esta ventana.",
		revealNewKey: "Mostrar clave",
		oldBackupKey:
			"Las copias de seguridad hechas antes de este cambio siguen necesitando su clave de recuperación original.",
		done: "Listo",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
