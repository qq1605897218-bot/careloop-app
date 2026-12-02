import UIKit
import Capacitor
import HealthKit

@UIApplicationMain
class AppDelegate: UIResponder, UIApplicationDelegate {

    var window: UIWindow?

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        return true
    }

    func application(_ app: UIApplication, open url: URL, options: [UIApplication.OpenURLOptionsKey: Any] = [:]) -> Bool {
        return ApplicationDelegateProxy.shared.application(app, open: url, options: options)
    }

    func application(_ application: UIApplication, continue userActivity: NSUserActivity, restorationHandler: @escaping ([UIUserActivityRestoring]?) -> Void) -> Bool {
        return ApplicationDelegateProxy.shared.application(application, continue: userActivity, restorationHandler: restorationHandler)
    }
}

class CareLoopBridgeViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(HealthSyncPlugin())
    }
}

/// Native iOS Apple HealthKit (HKHealthStore) Bridge for CareLoop
@objc(HealthSyncPlugin)
public class HealthSyncPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "HealthSyncPlugin"
    public let jsName = "HealthSync"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "checkPermissions", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "requestHealthPermissions", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "readLatestVitals", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openAlarmSettings", returnType: CAPPluginReturnPromise),
    ]

    private let healthStore = HKHealthStore()

    private func readTypes() -> Set<HKObjectType> {
        let ids: [HKQuantityTypeIdentifier] = [
            .heartRate,
            .bloodPressureSystolic,
            .bloodPressureDiastolic,
            .bloodGlucose,
            .bodyMass,
            .oxygenSaturation,
        ]
        var set = Set<HKObjectType>()
        for id in ids {
            if let t = HKObjectType.quantityType(forIdentifier: id) {
                set.insert(t)
            }
        }
        return set
    }

    @objc override public func checkPermissions(_ call: CAPPluginCall) {
        let available = HKHealthStore.isHealthDataAvailable()
        call.resolve([
            "healthHub": available ? "prompt" : "unsupported",
            "exactAlarm": "granted",
            "healthHubName": "Apple HealthKit（苹果健康）",
        ])
    }

    @objc func requestHealthPermissions(_ call: CAPPluginCall) {
        guard HKHealthStore.isHealthDataAvailable() else {
            call.resolve([
                "granted": false,
                "healthHub": "unsupported",
                "message": "当前设备不支持 Apple HealthKit。",
            ])
            return
        }
        healthStore.requestAuthorization(toShare: nil, read: readTypes()) { success, error in
            if let error = error {
                call.resolve([
                    "granted": false,
                    "healthHub": "denied",
                    "message": "苹果健康授权失败：\(error.localizedDescription)",
                ])
                return
            }
            call.resolve([
                "granted": success,
                "healthHub": success ? "granted" : "denied",
                "message": success ? "已完成 Apple HealthKit 授权！" : "未授予 Apple HealthKit 读取权限。",
            ])
        }
    }

    @objc func readLatestVitals(_ call: CAPPluginCall) {
        guard HKHealthStore.isHealthDataAvailable() else {
            call.resolve([
                "deviceName": "Apple HealthKit",
                "source": "apple_health",
                "readings": [],
            ])
            return
        }

        let specs: [(HKQuantityTypeIdentifier, String, HKUnit, String, Double)] = [
            (.heartRate, "heart_rate", HKUnit.count().unitDivided(by: .minute()), "bpm", 1.0),
            (.bloodPressureSystolic, "bp_sys", .millimeterOfMercury(), "mmHg", 1.0),
            (.bloodPressureDiastolic, "bp_dia", .millimeterOfMercury(), "mmHg", 1.0),
            (.bloodGlucose, "glucose_fasting", HKUnit.moleUnit(with: .milli, molarMass: HKUnitMolarMassBloodGlucose).unitDivided(by: .liter()), "mmol/L", 1.0),
            (.bodyMass, "weight_human", .gramUnit(with: .kilo), "kg", 1.0),
            (.oxygenSaturation, "spo2", .percent(), "%", 100.0),
        ]

        let group = DispatchGroup()
        let lock = NSLock()
        var readings: [[String: Any]] = []
        let formatter = ISO8601DateFormatter()
        let startDate = Calendar.current.date(byAdding: .day, value: -7, to: Date()) ?? Date().addingTimeInterval(-7 * 86400)
        let predicate = HKQuery.predicateForSamples(withStart: startDate, end: Date(), options: .strictStartDate)
        let sort = NSSortDescriptor(key: HKSampleSortIdentifierEndDate, ascending: false)

        for (id, metricKey, unit, unitLabel, multiplier) in specs {
            guard let qtyType = HKQuantityType.quantityType(forIdentifier: id) else { continue }
            group.enter()
            let query = HKSampleQuery(sampleType: qtyType, predicate: predicate, limit: 1, sortDescriptors: [sort]) { _, samples, _ in
                defer { group.leave() }
                guard let sample = samples?.first as? HKQuantitySample else { return }
                let raw = sample.quantity.doubleValue(for: unit) * multiplier
                let rounded = (raw * 10).rounded() / 10
                lock.lock()
                readings.append([
                    "metricKey": metricKey,
                    "value": rounded,
                    "unit": unitLabel,
                    "recordedAt": formatter.string(from: sample.endDate),
                    "note": "Apple 健康自动读取 (\(sample.sourceRevision.source.name))",
                ])
                lock.unlock()
            }
            healthStore.execute(query)
        }

        group.notify(queue: .main) {
            call.resolve([
                "deviceName": "Apple HealthKit / Watch",
                "source": "apple_health",
                "readings": readings,
            ])
        }
    }

    @objc func openAlarmSettings(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            if let url = URL(string: UIApplication.openSettingsURLString) {
                UIApplication.shared.open(url)
                call.resolve(["opened": true])
            } else {
                call.resolve(["opened": false])
            }
        }
    }
}
