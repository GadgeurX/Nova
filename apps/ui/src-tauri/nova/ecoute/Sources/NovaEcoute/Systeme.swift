import Foundation
import IOKit.ps

func surBatterie() -> Bool {
    guard let info = IOPSCopyPowerSourcesInfo()?.takeRetainedValue(),
          let type = IOPSGetProvidingPowerSourceType(info)?.takeUnretainedValue() as String? else { return false }
    return type == kIOPMBatteryPowerKey
}

/// Type d'appareil sans rien de personnel (`macbook-air`, `macbook-pro`, `mac`).
let nomAppareil: String = {
    var taille = 0
    sysctlbyname("hw.model", nil, &taille, nil, 0)
    var brut = [CChar](repeating: 0, count: max(taille, 1))
    sysctlbyname("hw.model", &brut, &taille, nil, 0)
    let modele = String(cString: brut).lowercased()
    let nom = (Host.current().localizedName ?? "").lowercased()
    if modele.contains("macbookair") || nom.contains("macbook air") { return "macbook-air" }
    if modele.contains("macbookpro") || nom.contains("macbook pro") { return "macbook-pro" }
    return "mac"
}()

/// Réglages locaux facultatifs : `~/Library/Application Support/Nova/ecoute.json`.
struct ReglagesLocaux: Decodable {
    var lieux: [String: String]?
    var modele: String?
    var modele_batterie: String?
}

func lireReglagesLocaux() -> ReglagesLocaux {
    let url = dossierModeles.deletingLastPathComponent().appendingPathComponent("ecoute.json")
    guard let data = try? Data(contentsOf: url), let r = try? JSONDecoder().decode(ReglagesLocaux.self, from: data) else {
        return ReglagesLocaux()
    }
    return r
}
