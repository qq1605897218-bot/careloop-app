import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { Printer, QrCode, X } from 'lucide-react'
import type { CareProfile, CareTask } from '../types'

type Props = {
  task: CareTask | null
  profile: CareProfile | null
  onClose: () => void
}

export function QrModal({ task, profile, onClose }: Props) {
  const [dataUrl, setDataUrl] = useState('')

  useEffect(() => {
    if (!task) return
    const targetUrl = `https://careloop.roomfit-lab.workers.dev/?task=${encodeURIComponent(task.id)}`
    let active = true
    void QRCode.toDataURL(targetUrl, {
      width: 240,
      margin: 2,
      color: { dark: '#143E36', light: '#FFFFFF' },
    }).then(url => {
      if (active) setDataUrl(url)
    })
    return () => {
      active = false
    }
  }, [task])

  if (!task) return null

  return (
    <div className="cl-modal-backdrop" onClick={onClose}>
      <div className="cl-modal-sheet" onClick={e => e.stopPropagation()} role="dialog" aria-label="药盒扫码打卡贴纸">
        <div className="cl-modal-head">
          <div className="cl-modal-title">
            <QrCode size={18} />
            <h3>药盒 / 粮桶专属扫码贴纸</h3>
          </div>
          <button type="button" className="cl-icon-btn" onClick={onClose} aria-label="关闭">
            <X size={18} />
          </button>
        </div>

        <div className="cl-qr-card">
          <div className="cl-qr-label">
            <span>{profile?.avatarEmoji || '💊'}</span>
            <div>
              <strong>
                {profile?.name || '成员'} · {task.title}
              </strong>
              <small>
                {task.dosage || '按医嘱剂量'} · 每日 {task.dueTime} · {task.guardHours}h 防重喂锁
              </small>
            </div>
          </div>

          {dataUrl ? (
            <img src={dataUrl} alt="扫码打卡二维码" className="cl-qr-img" />
          ) : (
            <div className="cl-qr-placeholder">生成二维码中…</div>
          )}

          <p className="cl-qr-tip">
            打印或截图贴在<strong>药盒 / 猫粮桶</strong>上：喂完药手机扫一下，直接弹出该药确认页；若 {task.guardHours}{' '}
            小时内其他家人已喂过，系统将自动红屏拦截防重喂！
          </p>
        </div>

        <div className="cl-modal-actions">
          <button type="button" className="cl-btn primary" onClick={() => window.print()}>
            <Printer size={16} /> 打印贴纸
          </button>
          <button type="button" className="cl-btn" onClick={onClose}>
            完成
          </button>
        </div>
      </div>
    </div>
  )
}
