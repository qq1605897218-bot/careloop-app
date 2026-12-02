import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'com.careloop.health',
  appName: 'CareLoop 宠家护',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
    iosScheme: 'capacitor',
    allowNavigation: ['careloop.roomfit-lab.workers.dev'],
  },
  plugins: {
    LocalNotifications: {
      smallIcon: 'ic_stat_careloop',
      iconColor: '#1C6B5C',
      sound: 'default',
    },
    BluetoothLe: {
      displayStrings: {
        scanning: '正在搜索附近蓝牙血压计、体重秤或心率手环…',
        cancel: '取消',
        availableDevices: '可连接的健康设备',
        noDeviceFound: '未发现支持标准 BLE GATT 的健康设备',
      },
    },
    StatusBar: {
      style: 'DARK',
      backgroundColor: '#F6F4EF',
    },
  },
  ios: {
    contentInset: 'automatic',
    preferredContentMode: 'mobile',
  },
  android: {
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
}

export default config
