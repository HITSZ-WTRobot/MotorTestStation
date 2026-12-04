import * as React from 'react';
import { useAtom } from 'jotai';
import {
  Zap,
  Target,
  Settings2,
  Activity,
  RefreshCw,
  Play,
  Square,
  OctagonAlert,
  Download,
  Trash2,
  Pause,
  Save,
  Upload,
  DownloadCloud,
  Lock,
  Cpu,
  Terminal,
  Monitor,
  Sliders,
  Columns2,
  Radio,
  ShieldAlert,
  CheckCircle2,
  SlidersHorizontal,
  Check,
  X,
  Clock,
  AlertCircle,
} from 'lucide-react';
import {
  mobileTabAtom,
  platformInfoAtom,
  serialPortsAtom,
  selectedPortAtom,
  baudRateAtom,
  connectionStatusAtom,
  activeControlModeAtom,
  draftVoltageAtom,
  appliedVoltageAtom,
  autoSyncVoltageAtom,
  draftTorqueAtom,
  appliedTorqueAtom,
  torqueEnabledAtom,
  feedbackValidAtom,
  commTimeoutWarningAtom,
  torqueLimitAtom,
  ramParamsAtom,
  draftParamsAtom,
  flashSaveStatusAtom,
  telemetryAtom,
  scopeConfigAtom,
  logsAtom,
  showRaw0x81Atom,
  pauseLogScrollAtom,
} from './store/atoms';
import {
  MAX_VOLTAGE,
  CommandType,
  PARAMETER_META_LIST,
  Result,
  StorageCodeNames,
  bytesToHex,
  encodeSetVoltage,
  encodeSetTorque,
  encodeSetTorqueEnabled,
  encodeSetParameter,
  encodeGetParameter,
  encodeSaveParameters,
  encodeGetState,
  StreamUnpacker,
} from './lib/protocol';
import {
  getPlatformInfo,
  listNativeSerialPorts,
  TransportManager,
  RequestQueue,
  type LogLevel,
} from './lib/transport';
import {
  OscilloscopeCanvas,
  type OscilloscopeHandle,
} from './components/OscilloscopeCanvas';

const VOLTAGE_PRESETS = [0.0, 3.3, 5.0, 8.0, 10.0, 12.0, 15.0, 18.0];
const TORQUE_PRESETS = [0.0, 0.5, 1.0, 1.5, 2.0, 2.5, 3.0];
const FLASH_STORAGE_LOCK_FAILED = 9;
type BottomDockMode = 'split' | 'params' | 'bus';

export function App() {
  const [mobileTab, setMobileTab] = useAtom(mobileTabAtom);
  const [platformInfo, setPlatformInfo] = useAtom(platformInfoAtom);

  const [serialPorts, setSerialPorts] = useAtom(serialPortsAtom);
  const [selectedPort, setSelectedPort] = useAtom(selectedPortAtom);
  const [baudRate, setBaudRate] = useAtom(baudRateAtom);
  const [connStatus, setConnStatus] = useAtom(connectionStatusAtom);
  const [bootFault, setBootFault] = React.useState<string | null>(null);
  const bootFaultRef = React.useRef<string | null>(null);

  const [activeMode, setActiveMode] = useAtom(activeControlModeAtom);

  const [draftVoltage, setDraftVoltage] = useAtom(draftVoltageAtom);
  const [appliedVoltage, setAppliedVoltage] = useAtom(appliedVoltageAtom);
  const [autoSyncVoltage, setAutoSyncVoltage] = useAtom(autoSyncVoltageAtom);

  const [draftTorque, setDraftTorque] = useAtom(draftTorqueAtom);
  const [appliedTorque, setAppliedTorque] = useAtom(appliedTorqueAtom);
  const [torqueEnabled, setTorqueEnabled] = useAtom(torqueEnabledAtom);
  const [feedbackValid, setFeedbackValid] = useAtom(feedbackValidAtom);
  const [commTimeoutWarning, setCommTimeoutWarning] = useAtom(commTimeoutWarningAtom);
  const [torqueLimit, setTorqueLimit] = useAtom(torqueLimitAtom);

  const [ramParams, setRamParams] = useAtom(ramParamsAtom);
  const [draftParams, setDraftParams] = useAtom(draftParamsAtom);
  const [flashSaveStatus, setFlashSaveStatus] = useAtom(flashSaveStatusAtom);

  const [telemetry, setTelemetry] = useAtom(telemetryAtom);
  const [scopeConfig, setScopeConfig] = useAtom(scopeConfigAtom);

  const [logs, setLogs] = useAtom(logsAtom);
  const [showRaw0x81, setShowRaw0x81] = useAtom(showRaw0x81Atom);
  const [pauseLogScroll, setPauseLogScroll] = useAtom(pauseLogScrollAtom);

  const [bottomDock, setBottomDock] = React.useState<BottomDockMode>('split');

  const scopeRef = React.useRef<OscilloscopeHandle | null>(null);
  const logContainerRef = React.useRef<HTMLDivElement | null>(null);
  const logIdCounter = React.useRef(1);

  const deviceSyncPendingRef = React.useRef(false);
  const autoSyncTimerRef = React.useRef<number | undefined>(undefined);
  const fpsCounterRef = React.useRef({ count: 0, lastTime: performance.now(), fps: 0 });
  const showRaw0x81Ref = React.useRef(showRaw0x81);
  React.useEffect(() => {
    showRaw0x81Ref.current = showRaw0x81;
  }, [showRaw0x81]);

  const appliedRef = React.useRef({
    torqueEnabled: false,
    appliedVoltage: 0.0,
  });
  React.useEffect(() => {
    appliedRef.current = { torqueEnabled, appliedVoltage };
  }, [torqueEnabled, appliedVoltage]);

  const appendLog = React.useCallback(
    (level: LogLevel, message: string) => {
      const now = new Date();
      const timeStr =
        now.toTimeString().split(' ')[0] +
        '.' +
        String(now.getMilliseconds()).padStart(3, '0');
      const dir =
        level === 'tx'
          ? 'TX'
          : level === 'rx'
            ? 'RX'
            : level === 'info'
              ? 'RSP'
              : level === 'warn'
                ? 'WARN'
                : 'ERR';
      const entryId = logIdCounter.current++;

      setLogs((prev) => {
        const next = [...prev, { id: entryId, time: timeStr, level, dir, content: message }];
        return next.length > 220 ? next.slice(next.length - 220) : next;
      });
    },
    [setLogs]
  );

  React.useEffect(() => {
    if (!pauseLogScroll && logContainerRef.current) {
      logContainerRef.current.scrollTop = logContainerRef.current.scrollHeight;
    }
  }, [logs, pauseLogScroll]);

  const transportRef = React.useRef<TransportManager | null>(null);
  const reqQueueRef = React.useRef<RequestQueue | null>(null);
  const unpackerRef = React.useRef<StreamUnpacker | null>(null);
  const isSavingRef = React.useRef(false);

  const syncDeviceState = React.useCallback(async () => {
    const reqQueue = reqQueueRef.current;
    if (!reqQueue || bootFaultRef.current) return;

    appendLog('info', '正在同步下位机状态与 6 项 RAM 参数...');
    try {
      const stResp = await reqQueue.enqueue(CommandType.GetState, (seq) =>
        encodeGetState(seq)
      );
      if (bootFaultRef.current) return;
      if (stResp.result === Result.Ok) {
        const fTarget = Math.fround(stResp.value);
        setAppliedTorque(fTarget);
        setDraftTorque(Number(fTarget.toFixed(3)));
      }

      const nextRam: Record<number, number> = {};
      const nextDraft: Record<number, string> = {};

      for (const meta of PARAMETER_META_LIST) {
        const pResp = await reqQueue.enqueue(CommandType.GetParameter, (seq) =>
          encodeGetParameter(meta.id, seq)
        );
        if (bootFaultRef.current) return;
        if (pResp.result === Result.Ok) {
          const fVal = Math.fround(pResp.value);
          nextRam[meta.id] = fVal;
          nextDraft[meta.id] = fVal.toFixed(meta.decimals);
          if (meta.id === 6) {
            setTorqueLimit(Number(fVal.toFixed(2)));
          }
        }
      }

      setRamParams((prev) => ({ ...prev, ...nextRam }));
      setDraftParams((prev) => ({ ...prev, ...nextDraft }));
      setFlashSaveStatus({ text: 'RAM 已同步', tone: 'idle' });
      appendLog('info', '已成功同步下位机全部状态与 6 项 RAM 参数');
    } catch (err: unknown) {
      if (bootFaultRef.current) return;
      const msg = err instanceof Error ? err.message : String(err);
      appendLog('warn', `同步未完全完成: ${msg}`);
    }
  }, [appendLog, setAppliedTorque, setDraftTorque, setTorqueLimit, setRamParams, setDraftParams, setFlashSaveStatus]);

  React.useEffect(() => {
    const loggedBootFaults = new Set<string>();
    let disposed = false;
    const unpacker = new StreamUnpacker({
      onFeedback: (fb) => {
        if (bootFaultRef.current !== null) {
          bootFaultRef.current = null;
          setBootFault(null);
          deviceSyncPendingRef.current = true;
        }

        const now = performance.now();
        fpsCounterRef.current.count++;
        if (now - fpsCounterRef.current.lastTime >= 1000) {
          fpsCounterRef.current.fps = fpsCounterRef.current.count;
          fpsCounterRef.current.count = 0;
          fpsCounterRef.current.lastTime = now;
        }

        if (deviceSyncPendingRef.current) {
          deviceSyncPendingRef.current = false;
          syncDeviceState();
        }

        scopeRef.current?.pushData(fb.voltage, fb.torque, now);

        setTelemetry((prev) => ({
          ...prev,
          voltage: fb.voltage,
          torque: fb.torque,
          vMin: prev.vMin === null ? fb.voltage : Math.min(prev.vMin, fb.voltage),
          vMax: prev.vMax === null ? fb.voltage : Math.max(prev.vMax, fb.voltage),
          tMax:
            prev.tMax === null
              ? Math.abs(fb.torque)
              : Math.max(prev.tMax, Math.abs(fb.torque)),
          fps: fpsCounterRef.current.fps,
          rxFrames: unpacker.stats.validFrames,
          crcErrors: unpacker.stats.crcErrors,
        }));

        if (showRaw0x81Ref.current) {
          const hex = bytesToHex(fb.rawBytes);
          appendLog(
            'rx',
            `#${fb.seq} V=${fb.voltage.toFixed(3)}V T=${fb.torque.toFixed(3)}N·m | ${hex}`
          );
        }
      },
      onResponse: (resp) => {
        if (bootFaultRef.current !== null) return;
        const matchState = reqQueueRef.current?.handleResponse(resp);
        if (matchState === 'late') return;

        setCommTimeoutWarning(false);
        setTorqueEnabled(resp.torqueEnabled);
        setFeedbackValid(resp.feedbackValid);

        const hex = bytesToHex(resp.rawBytes);
        const level: LogLevel = resp.result === Result.Ok ? 'info' : 'warn';
        appendLog(
          level,
          `#${resp.seq} ${resp.originalCmdName} → ${resp.resultName} [val=${resp.value.toFixed(4)} loop=${resp.torqueEnabled ? 'ON' : 'OFF'} fdb=${resp.feedbackValid ? 'OK' : 'WAIT'}] | ${hex}`
        );
      },
      onBootFault: ({ message }) => {
        setTelemetry((prev) => ({ ...prev, rxFrames: unpacker.stats.validFrames }));
        if (bootFaultRef.current === message) return;

        const wasLatched = bootFaultRef.current !== null;
        bootFaultRef.current = message;
        setBootFault(message);
        if (!wasLatched) {
          deviceSyncPendingRef.current = false;
          clearTimeout(autoSyncTimerRef.current);
          autoSyncTimerRef.current = undefined;
          reqQueueRef.current?.clear();
          setFeedbackValid(false);
          setCommTimeoutWarning(false);
        }
        if (!loggedBootFaults.has(message)) {
          loggedBootFaults.add(message);
          appendLog('error', `下位机启动失败：${message}`);
        }
      },
      onError: (err) => {
        appendLog('error', `[CRC Error] ${err.error}`);
        setTelemetry((prev) => ({
          ...prev,
          crcErrors: unpacker.stats.crcErrors,
        }));
      },
    });

    const transport = new TransportManager({
      onData: (chunk) => {
        if (!disposed) unpacker.feed(chunk);
      },
      onStatusChange: (st) => {
        if (disposed) return;
        if (!st.connected) {
          const hadActive =
            appliedRef.current.torqueEnabled || appliedRef.current.appliedVoltage > 0.01;
          setConnStatus({
            connected: false,
            mode: 'disconnected',
            label: hadActive
              ? '已断开 (注意: 下位机保持最后输出!)'
              : '未连接',
            warning: hadActive,
          });
          deviceSyncPendingRef.current = false;
          unpacker.reset();
          loggedBootFaults.clear();
          bootFaultRef.current = null;
          setBootFault(null);
          clearTimeout(autoSyncTimerRef.current);
          autoSyncTimerRef.current = undefined;
          reqQueueRef.current?.clear();
          setTorqueEnabled(false);
          setFeedbackValid(false);
        } else {
          setConnStatus({
            connected: true,
            mode: st.mode,
            label: st.label,
            warning: false,
          });
          deviceSyncPendingRef.current = bootFaultRef.current === null;
          if (st.mode === 'mock') setAppliedVoltage(0.0);
        }
      },
      onLog: (lvl, msg) => appendLog(lvl, msg),
    });

    const reqQueue = new RequestQueue(
      (frame) => {
        if (bootFaultRef.current !== null) {
          return Promise.reject(new Error('下位机启动失败，命令发送已暂停'));
        }
        return transport.send(frame);
      },
      (lvl, msg) => appendLog(lvl, msg),
      () =>
        setTelemetry((prev) => ({
          ...prev,
          txFrames: prev.txFrames + 1,
        })),
      () => setCommTimeoutWarning(true)
    );

    unpackerRef.current = unpacker;
    transportRef.current = transport;
    reqQueueRef.current = reqQueue;

    getPlatformInfo().then((info) => {
      setPlatformInfo(info);
      if (info.isTauri) {
        listNativeSerialPorts().then((ports) => {
          setSerialPorts(ports);
          if (ports.length > 0) {
            setSelectedPort(ports[0].portName);
          }
        });
      }
    });

    appendLog(
      'info',
      'Motor Test Station 已就绪 · 14B Little-Endian CRC16 引擎已启动'
    );

    return () => {
      disposed = true;
      clearTimeout(autoSyncTimerRef.current);
      autoSyncTimerRef.current = undefined;
      transport.disconnect();
      reqQueue.clear();
    };
  }, [appendLog, setConnStatus, setPlatformInfo, setSerialPorts, setSelectedPort, setTelemetry, setAppliedVoltage, setTorqueEnabled, setFeedbackValid, setCommTimeoutWarning, syncDeviceState]);

  const handleRefreshPorts = async () => {
    const ports = await listNativeSerialPorts();
    setSerialPorts(ports);
    if (ports.length > 0 && !ports.some((p) => p.portName === selectedPort)) {
      setSelectedPort(ports[0].portName);
    }
    appendLog('info', `扫描完成: 发现 ${ports.length} 个串口设备`);
  };

  const [isConnecting, setIsConnecting] = React.useState(false);

  const handleConnectHardware = async () => {
    if (isConnecting) return;
    const transport = transportRef.current;
    if (!transport) return;

    setIsConnecting(true);
    try {
      if (platformInfo.isTauri) {
        if (!selectedPort) {
          const ports = await listNativeSerialPorts();
          setSerialPorts(ports);
          if (ports.length === 0) {
            alert('未检测到物理串口，请检查 USB-TTL 适配器是否插入，或点击【仿真模式】按钮测试。');
            return;
          }
          await transport.connectNative(ports[0].portName, baudRate);
          setSelectedPort(ports[0].portName);
        } else {
          await transport.connectNative(selectedPort, baudRate);
        }
      } else {
        await transport.connectWebSerial(baudRate);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      alert(`连接串口失败: ${msg}`);
    } finally {
      setIsConnecting(false);
    }
  };

  const handleDisconnect = async () => {
    await transportRef.current?.disconnect();
  };

  const handleToggleMock = async () => {
    const transport = transportRef.current;
    if (!transport) return;
    if (connStatus.mode === 'mock') {
      await transport.disconnect();
    } else {
      await transport.startMock();
    }
  };

  const handleQueryState = async () => {
    const reqQueue = reqQueueRef.current;
    if (!reqQueue) return;
    try {
      const resp = await reqQueue.enqueue(CommandType.GetState, (seq) =>
        encodeGetState(seq)
      );
      if (resp.result === Result.Ok) {
        const fTarget = Math.fround(resp.value);
        setAppliedTorque(fTarget);
        appendLog(
          'info',
          `[GetState] T_target=${fTarget.toFixed(3)} N·m, loop=${resp.torqueEnabled ? 'ON' : 'OFF'}, fdb=${resp.feedbackValid ? 'OK' : 'WAIT'}`
        );
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      appendLog('error', `状态查询失败: ${msg}`);
    }
  };

  const sendTargetVoltage = React.useCallback(
    async (v: number) => {
      const reqQueue = reqQueueRef.current;
      if (!reqQueue) return false;
      const fVal = Math.fround(Math.max(0.0, Math.min(MAX_VOLTAGE, Number(v) || 0.0)));
      const stopping = fVal === 0.0;
      if (!stopping && isSavingRef.current) {
        appendLog('warn', '拒绝下发：Flash 保存过程中禁止非零手动电压');
        return false;
      }
      if (!stopping && torqueEnabled) {
        appendLog('warn', '拒绝下发：扭矩闭环开启中，禁止非零手动电压');
        return false;
      }

      try {
        const resp = await reqQueue.enqueue(CommandType.SetVoltage, (seq) =>
          encodeSetVoltage(fVal, seq)
        );
        if (resp.result === Result.Ok) {
          const accepted = Math.fround(resp.value);
          setAppliedVoltage(accepted);
          if (stopping) {
            setTorqueEnabled(false);
            appendLog('info', '停机已确认：电压目标为 0.00 V，闭环已关闭');
          } else {
            appendLog('info', `电压目标已生效: ${accepted.toFixed(2)} V`);
          }
          return true;
        } else {
          appendLog('warn', `${stopping ? '停机未确认' : '电压未生效'}: ${resp.resultName}`);
          return false;
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        appendLog('error', `${stopping ? '停机未确认' : '电压下发异常'}: ${msg}`);
        return false;
      }
    },
    [appendLog, setAppliedVoltage, setTorqueEnabled, torqueEnabled]
  );

  const latestVoltageDraftRef = React.useRef(0.0);
  const updateVoltageDraft = (val: number, forceSend = false) => {
    const clamped = Math.round(Math.max(0.0, Math.min(MAX_VOLTAGE, Number(val) || 0.0)) * 100) / 100;
    setDraftVoltage(clamped);
    latestVoltageDraftRef.current = clamped;
    if (forceSend) {
      clearTimeout(autoSyncTimerRef.current);
      autoSyncTimerRef.current = undefined;
      sendTargetVoltage(clamped);
    } else if (autoSyncVoltage && !isSavingRef.current && bootFaultRef.current === null) {
      if (autoSyncTimerRef.current === undefined) {
        autoSyncTimerRef.current = window.setTimeout(() => {
          autoSyncTimerRef.current = undefined;
          sendTargetVoltage(latestVoltageDraftRef.current);
        }, 50);
      }
    }
  };

  const sendTargetTorque = async (t: number): Promise<boolean> => {
    const reqQueue = reqQueueRef.current;
    if (!reqQueue) return false;
    const fVal = Math.fround(Math.max(0.0, Number(t) || 0.0));
    try {
      const resp = await reqQueue.enqueue(CommandType.SetTorque, (seq) =>
        encodeSetTorque(fVal, seq)
      );
      if (resp.result === Result.Ok) {
        const accepted = Math.fround(resp.value);
        setAppliedTorque(accepted);
        setDraftTorque(Number(accepted.toFixed(3)));
        appendLog('info', `扭矩目标已接受: ${accepted.toFixed(3)} N·m`);
        return true;
      } else {
        appendLog('warn', `扭矩目标被拒绝: ${resp.resultName}`);
        return false;
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      appendLog('error', `扭矩下发异常: ${msg}`);
      return false;
    }
  };

  const updateTorqueDraft = (val: number, forceSend = false) => {
    const clamped =
      Math.round(Math.max(0.0, Math.min(torqueLimit, Number(val) || 0.0)) * 1000) / 1000;
    setDraftTorque(clamped);
    if (forceSend) {
      sendTargetTorque(clamped);
    }
  };

  const isTogglingLoopRef = React.useRef(false);
  const handleSetTorqueLoopEnabled = async (enable: boolean) => {
    if (isTogglingLoopRef.current) return;
    if (enable && isSavingRef.current) {
      appendLog('warn', '拒绝启动闭环：正在保存 Flash');
      return;
    }
    const reqQueue = reqQueueRef.current;
    if (!reqQueue) return;
    try {
      if (enable) {
        const ok = await sendTargetTorque(draftTorque);
        if (!ok) {
          appendLog('warn', '扭矩目标下发失败，已中止闭环启动');
          return;
        }
        if (isSavingRef.current) {
          appendLog('warn', '已中止闭环启动：正在保存 Flash');
          return;
        }
      }
      const resp = await reqQueue.enqueue(CommandType.SetTorqueEnabled, (seq) =>
        encodeSetTorqueEnabled(enable, seq)
      );
      if (resp.result === Result.Ok) {
        if (enable) {
          appendLog('info', '扭矩闭环已【开启】');
        } else {
          setAppliedVoltage(0.0);
          appendLog('info', '扭矩闭环已【关闭】，停机已确认');
        }
      } else {
        appendLog('warn', `${enable ? '闭环启动失败' : '停机未确认'}: ${resp.resultName}`);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      appendLog('error', `${enable ? '闭环启动异常' : '停机未确认'}: ${msg}`);
    } finally {
      isTogglingLoopRef.current = false;
    }
  };

  const handleUpdateTorqueLimit = async (newLimit: number) => {
    const reqQueue = reqQueueRef.current;
    if (!reqQueue) return;
    const fLimit = Math.fround(newLimit);
    if (!Number.isFinite(fLimit) || fLimit <= 0) {
      alert('TorqueLimit 必须大于 0');
      return;
    }
    try {
      const resp = await reqQueue.enqueue(CommandType.SetParameter, (seq) =>
        encodeSetParameter(6, fLimit, seq)
      );
      if (resp.result === Result.Ok) {
        const appliedLimit = Math.fround(resp.value);
        setTorqueLimit(Number(appliedLimit.toFixed(2)));
        setRamParams((prev) => ({ ...prev, 6: appliedLimit }));
        setDraftParams((prev) => ({ ...prev, 6: appliedLimit.toFixed(2) }));

        const stResp = await reqQueue.enqueue(CommandType.GetState, (seq) =>
          encodeGetState(seq)
        );
        if (stResp.result === Result.Ok) {
          const clampedTarget = Math.fround(stResp.value);
          setAppliedTorque(clampedTarget);
          setDraftTorque(Number(clampedTarget.toFixed(3)));
        }
        appendLog('info', `TorqueLimit 已更新为: ${appliedLimit.toFixed(2)} N·m`);
      } else {
        appendLog('warn', `设置 TorqueLimit 失败: ${resp.resultName}`);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      appendLog('error', `设置 TorqueLimit 异常: ${msg}`);
    }
  };

  const handleApplyParamsToRam = async () => {
    const reqQueue = reqQueueRef.current;
    if (!reqQueue) return;

    // 前置边界校验：防止非法数值导致下位机直接报错或异常
    for (const meta of PARAMETER_META_LIST) {
      const rawVal = parseFloat(draftParams[meta.id] ?? '');
      const fVal = Math.fround(rawVal);
      if (!Number.isFinite(fVal)) {
        alert(`参数 ${meta.shortName} (${meta.label}) 输入非法，请输入有效数字`);
        return;
      }
      if ((meta.id === 5 || meta.id === 6) && fVal <= 0) {
        alert(`参数 ${meta.shortName} (${meta.label}) 必须严格大于 0`);
        return;
      }
      if (fVal < 0) {
        alert(`参数 ${meta.shortName} (${meta.label}) 不能为负数`);
        return;
      }
    }

    appendLog('info', '正在将修改的参数写入下位机 RAM...');
    let anyWritten = false;
    let limitUpdated = false;

    for (const meta of PARAMETER_META_LIST) {
      const rawVal = parseFloat(draftParams[meta.id] ?? '');
      const fVal = Math.fround(rawVal);
      if (Number.isFinite(fVal) && Math.abs(fVal - (ramParams[meta.id] ?? 0)) > 1e-6) {
        try {
          const resp = await reqQueue.enqueue(CommandType.SetParameter, (seq) =>
            encodeSetParameter(meta.id, fVal, seq)
          );
          if (resp.result === Result.Ok) {
            const appliedVal = Math.fround(resp.value);
            setRamParams((prev) => ({ ...prev, [meta.id]: appliedVal }));
            setDraftParams((prev) => ({
              ...prev,
              [meta.id]: appliedVal.toFixed(meta.decimals),
            }));
            anyWritten = true;
            if (meta.id === 6) {
              setTorqueLimit(Number(appliedVal.toFixed(2)));
              limitUpdated = true;
            }
            appendLog('info', `RAM 写入成功 [${meta.name} = ${appliedVal}]`);
          } else {
            appendLog('warn', `参数 ${meta.name} 写入被拒绝: ${resp.resultName}`);
          }
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : String(err);
          appendLog('error', `写入异常: ${msg}`);
        }
      }
    }

    if (limitUpdated) {
      try {
        const stResp = await reqQueue.enqueue(CommandType.GetState, (seq) =>
          encodeGetState(seq)
        );
        if (stResp.result === Result.Ok) {
          const clampedTarget = Math.fround(stResp.value);
          setAppliedTorque(clampedTarget);
          setDraftTorque(Number(clampedTarget.toFixed(3)));
        }
      } catch {}
    }

    if (anyWritten) {
      setFlashSaveStatus({ text: 'RAM 已应用', tone: 'applied' });
    }
  };

  const handleSafeSaveFlash = async () => {
    if (isSavingRef.current) return;
    const reqQueue = reqQueueRef.current;
    if (!reqQueue || !connStatus.connected) {
      alert('请先连接硬件串口或启动仿真模式');
      return;
    }

    // 前置参数边界检查
    for (const meta of PARAMETER_META_LIST) {
      const rawVal = parseFloat(draftParams[meta.id] ?? '');
      const fVal = Math.fround(rawVal);
      if (!Number.isFinite(fVal)) {
        alert(`参数 ${meta.shortName} (${meta.label}) 输入非法，请输入有效数字`);
        return;
      }
      if ((meta.id === 5 || meta.id === 6) && fVal <= 0) {
        alert(`参数 ${meta.shortName} (${meta.label}) 必须严格大于 0`);
        return;
      }
      if (fVal < 0) {
        alert(`参数 ${meta.shortName} (${meta.label}) 不能为负数`);
        return;
      }
    }

    isSavingRef.current = true;
    clearTimeout(autoSyncTimerRef.current);
    autoSyncTimerRef.current = undefined;
    setFlashSaveStatus({ text: '正在写入 Flash...', tone: 'saving' });
    let step = 'stop';
    try {
      appendLog('info', '[Flash 1/4] 下发 0V 停机指令并关闭闭环...');
      const stopResp = await reqQueue.enqueue(CommandType.SetVoltage, (seq) =>
        encodeSetVoltage(0.0, seq)
      );
      if (stopResp.result !== Result.Ok) {
        throw new Error(stopResp.resultName);
      }
      setAppliedVoltage(0.0);
      setTorqueEnabled(false);

      step = 'write_ram';
      appendLog('info', '[Flash 2/4] 同步全部待修改参数至 RAM...');
      let limitChanged = false;
      for (const meta of PARAMETER_META_LIST) {
        const fVal = Math.fround(parseFloat(draftParams[meta.id] ?? ''));
        if (Number.isFinite(fVal) && Math.abs(fVal - (ramParams[meta.id] ?? 0)) > 1e-6) {
          const pResp = await reqQueue.enqueue(CommandType.SetParameter, (seq) =>
            encodeSetParameter(meta.id, fVal, seq)
          );
          if (pResp.result !== Result.Ok) {
            throw new Error(`参数 ${meta.name} 写入失败: ${pResp.resultName}`);
          }
          const appliedVal = Math.fround(pResp.value);
          setRamParams((prev) => ({ ...prev, [meta.id]: appliedVal }));
          setDraftParams((prev) => ({
            ...prev,
            [meta.id]: appliedVal.toFixed(meta.decimals),
          }));
          if (meta.id === 6) {
            setTorqueLimit(Number(appliedVal.toFixed(2)));
            limitChanged = true;
          }
        }
      }

      if (limitChanged) {
        const stResp = await reqQueue.enqueue(CommandType.GetState, (seq) =>
          encodeGetState(seq)
        );
        if (stResp.result === Result.Ok) {
          const clampedTarget = Math.fround(stResp.value);
          setAppliedTorque(clampedTarget);
          setDraftTorque(Number(clampedTarget.toFixed(3)));
        }
      }

      step = 'save_flash';
      appendLog('info', '[Flash 3/4] 执行 SaveParameters (0x12) 扇区写入...');
      const saveResp = await reqQueue.enqueue(
        CommandType.SaveParameters,
        (seq) => encodeSaveParameters(seq),
        3000
      );

      if (saveResp.result === Result.OutputActive) {
        appendLog('error', `Flash 保存前置失败：输出未停止 (${saveResp.resultName})`);
        setFlashSaveStatus({ text: '输出未停止', tone: 'error' });
        return;
      }
      if (saveResp.result !== Result.Ok && saveResp.result !== Result.StorageError) {
        throw new Error(saveResp.resultName);
      }

      const storageCode = saveResp.value;
      const storageMsg = StorageCodeNames[storageCode] ?? `Code ${storageCode}`;

      if (saveResp.result === Result.Ok && storageCode === 0) {
        appendLog('info', `[Flash 4/4] Flash 烧录校验成功 (${storageMsg})`);
        setFlashSaveStatus({ text: '已存 Flash', tone: 'saved' });
      } else if (saveResp.result === Result.StorageError && storageCode === FLASH_STORAGE_LOCK_FAILED) {
        appendLog('error', `[Flash 4/4] 记录已通过回读校验，但未确认 Flash 重新上锁 (${storageMsg})`);
        setFlashSaveStatus({ text: '已回读，未确认上锁', tone: 'error' });
      } else {
        throw new Error(`存储返回错误: ${storageMsg}`);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      appendLog('error', `Flash 保存中断: ${step === 'stop' ? '停机未确认: ' : ''}${msg}`);
      if (step === 'save_flash' && msg.includes('Timeout')) {
        setFlashSaveStatus({ text: '结果未知', tone: 'unknown' });
      } else if (step === 'stop') {
        setFlashSaveStatus({ text: '停机未确认', tone: 'error' });
      } else {
        setFlashSaveStatus({ text: '保存失败', tone: 'error' });
      }
    } finally {
      isSavingRef.current = false;
    }
  };

  const handleExportCsv = () => {
    const csv = scopeRef.current?.exportCsv();
    if (!csv) {
      alert('当前无采样波形数据');
      return;
    }
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `stm32_telemetry_${new Date().toISOString().replace(/[:.]/g, '-')}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    appendLog('info', '已导出 CSV 遥测数据文件');
  };

  const acceptedVff = appliedTorque > 0 ? Math.min(appliedTorque / 0.5, MAX_VOLTAGE) : 0.0;
  const acceptedVmax = appliedTorque > 0 ? Math.min(acceptedVff + 1.5, MAX_VOLTAGE) : 0.0;

  const draftVff = draftTorque > 0 ? Math.min(draftTorque / 0.5, MAX_VOLTAGE) : 0.0;
  const draftVmax = draftTorque > 0 ? Math.min(draftVff + 1.5, MAX_VOLTAGE) : 0.0;

  const isVoltageSynced = Math.abs(draftVoltage - appliedVoltage) < 0.005;
  const isTorqueSynced = Math.abs(draftTorque - appliedTorque) < 0.001;

  const vCellsActive = Math.round((telemetry.voltage / MAX_VOLTAGE) * 16);
  const tCellsActive = Math.round((telemetry.torque / Math.max(0.1, torqueLimit)) * 16);

  return (
    <div className="w-screen h-screen min-w-0 min-h-0 overflow-hidden bg-[#f8fafc] flex flex-col text-slate-900 select-none">
      {/* =====================================================================
          顶部仪表横梁：品牌铭牌 + 双通道数字表头 + 串口连接与急停
         ===================================================================== */}
      <header className="shrink-0 min-w-0 border-b border-slate-200 bg-white">
        <div className="flex items-center justify-between gap-3 px-4 py-2.5 2xl:px-5 2xl:py-3 whitespace-nowrap overflow-x-auto overflow-y-hidden scrollbar-none min-w-0">
          {/* 1. 左侧品牌与平台标签 */}
          <div className="flex items-center gap-2.5 pr-1 shrink-0">
            <div className="flex h-10 w-10 2xl:h-11 2xl:w-11 items-center justify-center rounded-lg bg-slate-900 text-white shadow-2xs">
              <Cpu className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-[15px] 2xl:text-base font-semibold tracking-tight text-slate-900">
                  Motor Test Station
                </span>
                <span className="rounded px-1.5 py-0.5 font-mono text-[11px] font-medium bg-slate-100 text-slate-600 border border-slate-200">
                  {platformInfo.isTauri ? platformInfo.os.toUpperCase() : 'WEB'}
                </span>
              </div>
              <div className="hidden 2xl:block font-mono text-xs text-slate-500">
                100 Hz · 14-byte CRC16 · Vmax = Vff + 1.5V
              </div>
            </div>
          </div>
          {/* 2. 中央双通道数字表头与16段光柱 */}
          <div className="flex items-center justify-center gap-2 xl:gap-3 shrink-0">
            {/* CH-A：实测电压表头 */}
            <div className="flex items-center gap-3.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 xl:px-4 xl:py-2.5 shadow-2xs">
              <div>
                <div className="flex items-center gap-1.5 font-mono text-xs font-medium text-slate-600">
                  <span className="h-2 w-2 rounded-full bg-sky-600" />
                  CH-A 电压
                </div>
                <div className="flex items-baseline gap-1 font-mono tnum">
                  <span className="text-2xl 2xl:text-3xl leading-tight font-semibold tracking-tight text-sky-600">
                    {telemetry.voltage.toFixed(3)}
                  </span>
                  <span className="text-xs font-medium text-slate-400">V</span>
                </div>
              </div>
              <div className="hidden 2xl:flex flex-col gap-1.5 border-l border-slate-100 pl-3">
                <div className="flex gap-1">
                  {Array.from({ length: 16 }).map((_, idx) => (
                    <span
                      key={idx}
                      className={`h-3.5 w-1.5 rounded-[1px] transition-colors ${
                        idx < vCellsActive
                          ? idx > 13
                            ? 'bg-red-500'
                            : 'bg-sky-500'
                          : 'bg-slate-100'
                      }`}
                    />
                  ))}
                </div>
                <div className="flex gap-2.5 font-mono text-xs text-slate-500 tnum">
                  <span>Min:{telemetry.vMin === null ? '--' : telemetry.vMin.toFixed(2)}</span>
                  <span>Max:{telemetry.vMax === null ? '--' : telemetry.vMax.toFixed(2)}</span>
                  <span className="text-sky-700 font-medium">
                    Target:{appliedVoltage.toFixed(2)}V
                  </span>
                </div>
              </div>
            </div>

            {/* CH-B：实测扭矩表头 */}
            <div className="flex items-center gap-3.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 xl:px-4 xl:py-2.5 shadow-2xs">
              <div>
                <div className="flex items-center gap-1.5 font-mono text-xs font-medium text-slate-600">
                  <span className="h-2 w-2 rounded-full bg-amber-600" />
                  CH-B 扭矩
                </div>
                <div className="flex items-baseline gap-1 font-mono tnum">
                  <span className="text-2xl 2xl:text-3xl leading-tight font-semibold tracking-tight text-amber-600">
                    {telemetry.torque.toFixed(3)}
                  </span>
                  <span className="text-xs font-medium text-slate-400">
                    N·m
                  </span>
                </div>
              </div>
              <div className="hidden 2xl:flex flex-col gap-1.5 border-l border-slate-100 pl-3">
                <div className="flex gap-1">
                  {Array.from({ length: 16 }).map((_, idx) => (
                    <span
                      key={idx}
                      className={`h-3.5 w-1.5 rounded-[1px] transition-colors ${
                        idx < tCellsActive
                          ? idx > 13
                            ? 'bg-red-500'
                            : 'bg-amber-500'
                          : 'bg-slate-100'
                      }`}
                    />
                  ))}
                </div>
                <div className="flex gap-2.5 font-mono text-xs text-slate-500 tnum">
                  <span>Peak:{telemetry.tMax === null ? '--' : telemetry.tMax.toFixed(2)}</span>
                  <span>Limit:{torqueLimit.toFixed(2)}</span>
                  <span
                    className={`font-medium ${
                      torqueEnabled ? 'text-emerald-600' : 'text-slate-400'
                    }`}
                  >
                    {torqueEnabled ? 'Loop: On' : 'Loop: Off'}
                  </span>
                </div>
              </div>
            </div>

            {/* 通信统计胶囊 */}
            <div className="hidden 2xl:grid grid-cols-2 gap-x-3.5 gap-y-0.5 rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-1.5 font-mono text-xs tnum">
              <span className="text-slate-500">
                Rx: <strong className="font-semibold text-slate-800">{telemetry.rxFrames}</strong>
              </span>
              <span className="text-slate-500">
                Tx: <strong className="font-semibold text-slate-800">{telemetry.txFrames}</strong>
              </span>
              <span className="text-slate-500">
                Fps: <strong className="font-semibold text-slate-800">{telemetry.fps}Hz</strong>
              </span>
              <span className="text-slate-500">
                CRC: <strong className={telemetry.crcErrors > 0 ? 'font-semibold text-red-600' : 'text-slate-400'}>{telemetry.crcErrors}</strong>
              </span>
            </div>
            <div className="hidden lg:flex 2xl:hidden items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-2.5 py-1.5 font-mono text-xs tnum text-slate-500">
              <span>Rx: <strong className="font-semibold text-slate-800">{telemetry.rxFrames}</strong></span>
              <span>Fps: <strong className="font-semibold text-slate-800">{telemetry.fps}Hz</strong></span>
            </div>
          </div>
          {/* 3. 右侧硬件连接与安全急停操作台 */}
          <div className="flex items-center gap-2 shrink-0">
            <div
              className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1 font-mono text-xs font-medium tnum ${
                connStatus.warning
                  ? 'border-red-200 bg-red-50 text-red-700'
                  : connStatus.connected
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                    : 'border-slate-200 bg-slate-50 text-slate-500'
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  !connStatus.connected
                    ? 'bg-slate-400'
                    : connStatus.mode === 'mock'
                      ? 'bg-amber-500'
                      : 'bg-emerald-500'
                }`}
              />
              <span className="max-w-[95px] xl:max-w-[150px] truncate">{connStatus.label}</span>
            </div>

            {platformInfo.isTauri && (
              <div className="flex items-center gap-1">
                <select
                  value={selectedPort}
                  onChange={(e) => setSelectedPort(e.target.value)}
                  disabled={connStatus.connected}
                  title="选择物理串口"
                  className="h-9 w-22 xl:w-28 rounded-lg border border-slate-200 bg-white px-2 font-mono text-xs text-slate-700 outline-none focus:border-slate-900"
                >
                  {serialPorts.length === 0 ? (
                    <option value="">无可用串口</option>
                  ) : (
                    serialPorts.map((p) => (
                      <option key={p.portName} value={p.portName}>
                        {p.label}
                      </option>
                    ))
                  )}
                </select>
                <button
                  type="button"
                  onClick={handleRefreshPorts}
                  disabled={connStatus.connected}
                  title="扫描系统串口"
                  className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:border-slate-400 hover:text-slate-900 cursor-pointer disabled:opacity-40"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            <select
              value={baudRate}
              onChange={(e) => setBaudRate(Number(e.target.value))}
              disabled={connStatus.connected}
              title="波特率"
              className="h-9 w-20 xl:w-24 rounded-lg border border-slate-200 bg-white px-2 font-mono text-xs tnum text-slate-700 outline-none focus:border-slate-900"
            >
              <option value={115200}>115200</option>
              <option value={921600}>921600</option>
              <option value={460800}>460800</option>
              <option value={230400}>230400</option>
            </select>

            {!connStatus.connected || connStatus.mode === 'mock' ? (
              <button
                type="button"
                onClick={handleConnectHardware}
                disabled={isConnecting}
                className="flex h-9 items-center gap-1.5 rounded-lg bg-sky-600 px-3.5 text-xs font-medium text-white hover:bg-sky-700 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              >
                {isConnecting ? (
                  <>
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                    <span className="hidden xl:inline">连接中...</span>
                  </>
                ) : (
                  <>
                    <Zap className="h-3.5 w-3.5" />
                    <span className="hidden xl:inline">连接串口</span>
                    <span className="xl:hidden">连接</span>
                  </>
                )}
              </button>
            ) : (
              <button
                type="button"
                onClick={handleDisconnect}
                className="flex h-9 items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3.5 text-xs font-medium text-red-600 hover:bg-red-100 cursor-pointer transition-colors"
              >
                <span className="hidden xl:inline">断开连接</span>
                <span className="xl:hidden">断开</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleToggleMock}
              className={`flex h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium cursor-pointer transition-colors ${
                connStatus.mode === 'mock'
                  ? 'border-amber-500 bg-amber-500 text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Radio className="h-3.5 w-3.5" />
              <span className="hidden xl:inline">{connStatus.mode === 'mock' ? '停止仿真' : '仿真模式'}</span>
              <span className="xl:hidden">{connStatus.mode === 'mock' ? '停止' : '仿真'}</span>
            </button>

            {/* 全局安全急停按钮 */}
            <button
              type="button"
              onClick={() => {
                updateVoltageDraft(0.0, true);
                appendLog('warn', '【急停触发】下发 0.00V 并脱离闭环');
              }}
              className="flex h-9 items-center gap-1.5 rounded-lg bg-red-600 px-3.5 font-mono text-xs font-semibold text-white hover:bg-red-700 active:scale-[0.98] transition-all cursor-pointer"
            >
              <OctagonAlert className="h-3.5 w-3.5" />
              急停 0V
            </button>
          </div>
        </div>
        {bootFault !== null && (
          <div role="alert" aria-atomic="true" className="flex items-start gap-2 border-t border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-900">
            <ShieldAlert aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
            <p>
              <strong>下位机启动失败</strong>：{bootFault}。命令发送已暂停。
            </p>
          </div>
        )}
      </header>

      {/* =====================================================================
          主工作台：中央全画幅示波器 + 底部参数/报文双舱 + 右侧推子主控舱
         ===================================================================== */}
      <div className="flex-1 min-h-0 min-w-0 grid grid-cols-[minmax(0,1fr)_420px] 2xl:grid-cols-[minmax(0,1fr)_460px] overflow-hidden">
        {/* -------------------------------------------------------------------
            左/中主舞台：全画幅示波器 + 底部参数与报文双联舱
           ------------------------------------------------------------------- */}
        <div className="flex flex-col min-h-0 min-w-0 border-r border-slate-200 overflow-hidden">
          {/* A. 中央舞台：双通道数字示波器 */}
          <div className="flex-1 min-h-0 min-w-0 flex flex-col bg-white overflow-hidden">
            {/* 示波器工具横条 */}
            <div className="flex items-center justify-between gap-2.5 border-b border-slate-200 bg-white px-3.5 py-1.5 whitespace-nowrap overflow-hidden">
              <div className="flex items-center gap-2">
                <Activity className="h-4 w-4 text-slate-500" />
                <span className="text-xs font-semibold text-slate-800">
                  双通道实时示波器
                </span>
                <span className="rounded px-1.5 py-0.5 font-mono text-[10px] font-medium bg-emerald-50 border border-emerald-200 text-emerald-700">
                  60 FPS
                </span>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <div className="flex rounded-md border border-slate-200 bg-slate-50 p-0.5">
                  {[250, 500, 1000, 2000].map((pts) => (
                    <button
                      key={pts}
                      type="button"
                      onClick={() =>
                        setScopeConfig((prev) => ({ ...prev, maxPoints: pts }))
                      }
                      className={`rounded px-2.5 py-0.5 font-mono text-xs font-medium cursor-pointer transition-colors ${
                        scopeConfig.maxPoints === pts
                          ? 'bg-white text-slate-900 shadow-2xs font-semibold'
                          : 'text-slate-500 hover:text-slate-900'
                      }`}
                    >
                      {pts} pts
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() =>
                    setScopeConfig((prev) => ({
                      ...prev,
                      showTargetRef: !prev.showTargetRef,
                    }))
                  }
                  className={`h-7.5 rounded-md border px-2.5 text-xs font-medium cursor-pointer transition-colors ${
                    scopeConfig.showTargetRef
                      ? 'border-slate-300 bg-slate-100 text-slate-900'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  参考线: {scopeConfig.showTargetRef ? '开' : '关'}
                </button>

                <button
                  type="button"
                  onClick={() =>
                    setScopeConfig((prev) => ({ ...prev, isPaused: !prev.isPaused }))
                  }
                  className={`flex h-7.5 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium cursor-pointer transition-colors ${
                    scopeConfig.isPaused
                      ? 'border-amber-400 bg-amber-500 text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {scopeConfig.isPaused ? (
                    <>
                      <Play className="h-3 w-3" /> 继续
                    </>
                  ) : (
                    <>
                      <Pause className="h-3 w-3" /> 暂停
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    scopeRef.current?.clear();
                    setTelemetry((prev) => ({
                      ...prev,
                      vMin: null,
                      vMax: null,
                      tMax: null,
                    }));
                  }}
                  className="flex h-7.5 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-600 hover:border-slate-300 hover:text-slate-900 cursor-pointer"
                >
                  <Trash2 className="h-3 w-3" /> 清空
                </button>

                <button
                  type="button"
                  onClick={handleExportCsv}
                  className="flex h-7.5 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 font-mono text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <Download className="h-3 w-3" /> CSV
                </button>
              </div>
            </div>

            {/* 示波器画布 */}
            <div className="flex-1 min-h-0 min-w-0 relative overflow-hidden">
              <OscilloscopeCanvas
                ref={scopeRef}
                maxPoints={scopeConfig.maxPoints}
                showTargetRef={scopeConfig.showTargetRef}
                isPaused={scopeConfig.isPaused}
                mode={activeMode}
                vTarget={appliedVoltage}
                tTarget={appliedTorque}
                vCeiling={acceptedVmax}
                torqueEnabled={torqueEnabled}
              />
            </div>
          </div>

          {/* B. 底部双联机架舱：6 参数调优 (RAM / Flash) + 14B 报文流 */}
          <div className="shrink-0 h-[265px] 2xl:h-[295px] min-w-0 border-t border-slate-200 bg-[#f8fafc] flex flex-col overflow-hidden">
            {/* 机架顶部切换与保存栏 */}
            <div className="flex items-center justify-between gap-2 border-b border-slate-200 bg-white px-4 py-2 whitespace-nowrap overflow-hidden">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setBottomDock('split')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium cursor-pointer transition-colors ${
                    bottomDock === 'split'
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900'
                  }`}
                >
                  <Columns2 className="h-3.5 w-3.5" />
                  分屏同显
                </button>
                <button
                  type="button"
                  onClick={() => setBottomDock('params')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium cursor-pointer transition-colors ${
                    bottomDock === 'params'
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900'
                  }`}
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  6 参数调优 (PID/EKF)
                </button>
                <button
                  type="button"
                  onClick={() => setBottomDock('bus')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium cursor-pointer transition-colors ${
                    bottomDock === 'bus'
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900'
                  }`}
                >
                  <Terminal className="h-3.5 w-3.5" />
                  通信报文 ({logs.length})
                </button>
              </div>

              {/* 参数读写与停机保存动作 */}
              <div className="flex items-center gap-2">
                <span
                  className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 font-mono text-xs font-medium ${
                    flashSaveStatus.tone === 'saved'
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                      : flashSaveStatus.tone === 'error'
                        ? 'border-red-200 bg-red-50 text-red-700'
                        : flashSaveStatus.tone === 'dirty' ||
                            flashSaveStatus.tone === 'saving' ||
                            flashSaveStatus.tone === 'unknown'
                          ? 'border-amber-200 bg-amber-50 text-amber-800'
                          : 'border-slate-200 bg-slate-50 text-slate-600'
                  }`}
                >
                  <span
                    className={`h-2 w-2 rounded-full ${
                      flashSaveStatus.tone === 'saved'
                        ? 'bg-emerald-500'
                        : flashSaveStatus.tone === 'error'
                          ? 'bg-red-500'
                          : flashSaveStatus.tone === 'dirty' || flashSaveStatus.tone === 'saving'
                            ? 'bg-amber-500'
                            : 'bg-slate-400'
                    }`}
                  />
                  {flashSaveStatus.text}
                </span>
                <button
                  type="button"
                  onClick={syncDeviceState}
                  className="flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <DownloadCloud className="h-3.5 w-3.5" /> 读取 RAM
                 </button>
                <button
                  type="button"
                  onClick={handleApplyParamsToRam}
                  className="flex h-8 items-center gap-1.5 rounded-lg bg-slate-900 px-3 text-xs font-medium text-white hover:bg-slate-800 cursor-pointer"
                >
                  <Upload className="h-3.5 w-3.5" /> 写入 RAM
                </button>
                <button
                  type="button"
                  onClick={handleSafeSaveFlash}
                  disabled={flashSaveStatus.tone === 'saving'}
                  className="flex h-8 items-center gap-1.5 rounded-lg border border-amber-500 bg-amber-50 px-3 text-xs font-medium text-amber-900 hover:bg-amber-100 cursor-pointer transition-colors disabled:opacity-40"
                >
                  <Save className="h-3.5 w-3.5" /> 停机存 Flash
                </button>
              </div>
            </div>

            {/* 机架内容区 */}
            <div className="flex-1 min-h-0 grid grid-cols-1 xl:grid-cols-12 overflow-hidden">
              {/* 1) 6通道合成器式参数条 */}
              <div
                className={`${
                  bottomDock === 'bus'
                    ? 'hidden'
                    : bottomDock === 'params'
                      ? 'xl:col-span-12'
                      : 'xl:col-span-7'
                } p-2.5 overflow-y-auto border-r border-slate-200`}
              >
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2 h-full">
                  {PARAMETER_META_LIST.map((meta) => {
                    const currentRam = ramParams[meta.id] ?? meta.defaultVal;
                    const draftStr = draftParams[meta.id] ?? currentRam.toFixed(meta.decimals);
                    const fDraft = Math.fround(parseFloat(draftStr));
                    const isDirty =
                      Number.isFinite(fDraft) && Math.abs(fDraft - currentRam) > 1e-6;

                    return (
                      <div
                        key={meta.id}
                        className={`flex flex-col justify-between rounded-lg border p-2 bg-white transition-colors ${
                          isDirty
                            ? 'border-amber-400 bg-amber-50/30'
                            : 'border-slate-200'
                        }`}
                      >
                        <div>
                          <div className="flex items-center justify-between">
                            <span className="font-mono text-xs font-semibold text-slate-800">
                              {meta.shortName}
                            </span>
                            <span
                              className={`h-1.5 w-1.5 rounded-full ${
                                isDirty ? 'bg-amber-500' : 'bg-emerald-500'
                              }`}
                              title={isDirty ? '已修改 (待写入 RAM)' : '与下位机 RAM 一致'}
                            />
                          </div>
                          <div className="mt-1 text-[10px] text-slate-500 leading-tight line-clamp-2">
                            {meta.description}
                          </div>
                        </div>

                        <div className="mt-2 space-y-1">
                          <div className="flex items-center justify-between rounded bg-slate-50 border border-slate-200/80 px-1.5 py-0.5 font-mono text-[10px] tnum">
                            <span className="text-slate-400">RAM</span>
                            <span className="font-medium text-slate-700">
                              {currentRam.toFixed(meta.decimals)}
                            </span>
                          </div>
                          <input
                            type="number"
                            step={meta.step}
                            min={meta.min}
                            value={draftStr}
                            onChange={(e) => {
                              const val = e.target.value;
                              setDraftParams((prev) => ({ ...prev, [meta.id]: val }));
                              setFlashSaveStatus({ text: '待写入 RAM', tone: 'dirty' });
                            }}
                            className="h-7.5 w-full rounded border border-slate-200 bg-white px-1.5 text-right font-mono text-xs font-medium tnum text-slate-900 outline-none focus:border-slate-900"
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* 2) 14字节报文总线流 */}
              <div
                className={`${
                  bottomDock === 'params'
                    ? 'hidden'
                    : bottomDock === 'bus'
                      ? 'xl:col-span-12'
                      : 'xl:col-span-5'
                } flex flex-col min-h-0 bg-white`}
              >
                <div className="flex items-center justify-between border-b border-slate-100 bg-sky-50/40 px-2.5 py-1 text-[10px]">
                  <span className="font-mono font-bold text-slate-600">
                    报文监视器 (TX / 0x82 常显)
                  </span>
                  <div className="flex items-center gap-2.5">
                    <label className="flex items-center gap-1 text-slate-600 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={showRaw0x81}
                        onChange={(e) => setShowRaw0x81(e.target.checked)}
                        className="accent-sky-600"
                      />
                      <span>打印 0x81</span>
                    </label>
                    <label className="flex items-center gap-1 text-slate-600 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={pauseLogScroll}
                        onChange={(e) => setPauseLogScroll(e.target.checked)}
                        className="accent-sky-600"
                      />
                      <span>暂停</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => setLogs([])}
                      className="text-slate-400 hover:text-red-500 cursor-pointer font-bold"
                    >
                      清空
                    </button>
                  </div>
                </div>
                <div
                  ref={logContainerRef}
                  className="flex-1 overflow-y-auto p-2 font-mono text-[10.5px] leading-relaxed tnum bg-white"
                >
                  {logs.length === 0 ? (
                    <div className="text-slate-400">暂无报文记录...</div>
                  ) : (
                    logs.map((entry) => (
                      <div
                        key={entry.id}
                        className="mb-1 flex items-baseline gap-1.5 border-b border-slate-100 pb-0.5"
                      >
                        <span className="shrink-0 text-[9.5px] text-slate-400">
                          {entry.time}
                        </span>
                        <span
                          className={`shrink-0 rounded px-1 py-0.2 text-[9px] font-black ${
                            entry.level === 'tx'
                              ? 'bg-sky-100 text-sky-700'
                              : entry.level === 'rx'
                                ? 'bg-emerald-100 text-emerald-700'
                                : entry.level === 'warn'
                                  ? 'bg-amber-100 text-amber-800'
                                  : entry.level === 'error'
                                    ? 'bg-red-100 text-red-700'
                                    : 'bg-indigo-100 text-indigo-700'
                          }`}
                        >
                          {entry.dir}
                        </span>
                        <span className="break-all text-slate-700">
                          {entry.content}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* -------------------------------------------------------------------
            右侧推子主控舱：二选一模式切换 + 双参数推子控制
           ------------------------------------------------------------------- */}
        <aside className="flex flex-col min-h-0 min-w-0 bg-white overflow-y-auto">
          {/* 1. 顶部模式二选一切换器 */}
          <div className="border-b border-slate-200 bg-white p-3">
            <div className="mb-2 flex items-center justify-between text-[11px] font-medium text-slate-500">
              <span>控制模式切换</span>
              <button
                type="button"
                onClick={handleQueryState}
                disabled={!connStatus.connected}
                className="font-mono text-sky-600 hover:underline cursor-pointer disabled:opacity-40"
              >
                GetState (0x13)
              </button>
            </div>
            <div className="grid grid-cols-2 gap-1.5 rounded-lg border border-slate-200 bg-slate-50 p-1">
              <button
                type="button"
                onClick={() => setActiveMode('voltage')}
                className={`flex items-center justify-center gap-2 rounded-md py-2.5 text-xs xl:text-sm font-semibold transition-all cursor-pointer ${
                  activeMode === 'voltage'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                }`}
              >
                <Zap className="h-4 w-4 text-sky-600" />
                <span>手动电压</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveMode('torque')}
                className={`flex items-center justify-center gap-2 rounded-md py-2.5 text-xs xl:text-sm font-semibold transition-all cursor-pointer ${
                  activeMode === 'torque'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                }`}
              >
                <Target className="h-4 w-4 text-amber-600" />
                <span>扭矩闭环</span>
              </button>
            </div>
          </div>

          {/* 2. 主控舱内容区 */}
          {activeMode === 'voltage' ? (
            <div className="flex-1 flex flex-col justify-between p-4 space-y-4">
              <div className="space-y-3.5">
                {/* 设定值 vs 下位机已生效对比窗 */}
                <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-3.5">
                  <div className="flex items-center justify-between text-xs font-medium text-slate-600">
                    <span>电压开环控制 (V_target)</span>
                    <span
                      className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-medium ${
                        isVoltageSynced
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          : 'bg-amber-50 text-amber-700 border border-amber-200'
                      }`}
                    >
                      {isVoltageSynced ? <Check className="h-3 w-3" /> : <Clock className="h-3 w-3" />}
                      {isVoltageSynced ? '已同步' : '待下发'}
                    </span>
                  </div>
                  <div className="mt-2.5 flex items-baseline justify-between font-mono tnum">
                    <div>
                      <div className="text-xs text-slate-400">
                        设定目标 (SET)
                      </div>
                      <div className="text-3xl xl:text-4xl font-semibold text-slate-900">
                        {draftVoltage.toFixed(2)} <span className="text-sm font-normal text-slate-400">V</span>
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-xs text-slate-400">
                        MCU 已生效
                      </div>
                      <div className="text-xl xl:text-2xl font-medium text-slate-600">
                        {appliedVoltage.toFixed(2)} <span className="text-sm text-slate-400">V</span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* 闭环互锁警告横幅 */}
                {torqueEnabled && (
                  <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-3">
                    <div className="flex items-center gap-1.5 text-xs font-medium text-amber-900">
                      <Lock className="h-3.5 w-3.5 text-amber-600" />
                      扭矩闭环运行中 (ModeConflict 互锁)
                    </div>
                    <p className="mt-1 text-[11px] text-amber-800 leading-relaxed">
                      闭环开启时禁止发送非零手动电压。请先关闭闭环或点击 0V 停机。
                    </p>
                  </div>
                )}

                {/* 控制参数 1：目标输出电压推子与预设矩阵 */}
                <div className="rounded-xl border border-slate-200 bg-white p-3.5">
                  <div className="mb-2 flex items-center justify-between text-xs font-medium">
                    <span className="text-slate-700">
                      目标电压设定
                    </span>
                    <span className="font-mono text-slate-500">0.0 ~ 18.0 V</span>
                  </div>
                  <div className="py-2">
                    <input
                      type="range"
                      min={0}
                      max={18}
                      step={0.05}
                      value={draftVoltage}
                      disabled={torqueEnabled}
                      onChange={(e) => updateVoltageDraft(parseFloat(e.target.value), false)}
                      className="studio-fader-blue w-full"
                    />
                  </div>
                  <div className="mt-2.5 grid grid-cols-4 gap-1.5">
                    {VOLTAGE_PRESETS.map((v) => {
                      const active = Math.abs(draftVoltage - v) < 0.05;
                      return (
                        <button
                          key={v}
                          type="button"
                          disabled={torqueEnabled}
                          onClick={() => updateVoltageDraft(v, autoSyncVoltage)}
                          className={`rounded-lg border py-2 font-mono text-xs xl:text-sm font-semibold tnum transition-colors cursor-pointer disabled:opacity-40 disabled:pointer-events-none ${
                            active
                              ? 'border-slate-900 bg-slate-900 text-white'
                              : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'
                          }`}
                        >
                          {v.toFixed(1)}V
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 控制参数 2：步进微调增量 */}
                <div className="rounded-xl border border-slate-200 bg-white p-3.5">
                  <div className="mb-2 flex items-center justify-between text-xs font-medium">
                    <span className="text-slate-700">
                      步进微调 (Step)
                    </span>
                    <span className="font-mono text-[11px] text-slate-400">±0.2V / ±0.5V / ±1.0V</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={torqueEnabled}
                      onClick={() => updateVoltageDraft(draftVoltage - 0.2, autoSyncVoltage)}
                      className="h-10 w-16 rounded-lg border border-slate-200 bg-white font-mono text-sm font-semibold text-slate-700 hover:border-slate-300 hover:bg-slate-50 cursor-pointer disabled:opacity-40"
                    >
                      -0.2V
                    </button>
                    <input
                      type="number"
                      min={0}
                      max={18}
                      step={0.1}
                      value={draftVoltage}
                      disabled={torqueEnabled}
                      onChange={(e) => updateVoltageDraft(parseFloat(e.target.value), false)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') sendTargetVoltage(draftVoltage);
                      }}
                      className="h-10 flex-1 rounded-lg border border-slate-200 bg-white text-center font-mono text-base font-semibold tnum text-slate-900 outline-none focus:border-slate-900 disabled:opacity-50"
                    />
                    <button
                      type="button"
                      disabled={torqueEnabled}
                      onClick={() => updateVoltageDraft(draftVoltage + 0.2, autoSyncVoltage)}
                      className="h-10 w-16 rounded-lg border border-slate-200 bg-white font-mono text-sm font-semibold text-slate-700 hover:border-slate-300 hover:bg-slate-50 cursor-pointer disabled:opacity-40"
                    >
                      +0.2V
                    </button>
                  </div>
                  <div className="mt-2 grid grid-cols-4 gap-1.5">
                    {[-1.0, -0.5, 0.5, 1.0].map((delta) => (
                      <button
                        key={delta}
                        type="button"
                        disabled={torqueEnabled}
                        onClick={() =>
                          updateVoltageDraft(draftVoltage + delta, autoSyncVoltage)
                        }
                        className="rounded-md border border-slate-200 bg-white py-1.5 font-mono text-xs font-semibold text-slate-600 hover:border-slate-300 hover:bg-slate-50 cursor-pointer disabled:opacity-40"
                      >
                        {delta > 0 ? `+${delta.toFixed(1)}V` : `${delta.toFixed(1)}V`}
                      </button>
                    ))}
                  </div>
                </div>

                {/* 实时自动下发开关 */}
                <label className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-600 cursor-pointer">
                  <span>拖动滑块或步进时自动下发 (20Hz)</span>
                  <input
                    type="checkbox"
                    checked={autoSyncVoltage}
                    onChange={(e) => setAutoSyncVoltage(e.target.checked)}
                    className="h-4 w-4 accent-sky-600 cursor-pointer"
                  />
                </label>
              </div>

              {/* 底部执行按钮 */}
              <div className="grid grid-cols-2 gap-2.5 pt-2">
                <button
                  type="button"
                  disabled={torqueEnabled}
                  onClick={() => sendTargetVoltage(draftVoltage)}
                  className="flex h-11 items-center justify-center gap-2 rounded-xl bg-sky-600 text-sm font-semibold text-white hover:bg-sky-700 cursor-pointer disabled:opacity-45 disabled:pointer-events-none transition-colors"
                >
                  {torqueEnabled ? (
                    <>
                      <Lock className="h-4 w-4" />
                      闭环中已锁定
                    </>
                  ) : (
                    <>
                      <Zap className="h-4 w-4" />
                      下发电压目标
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    appendLog('warn', '【软件停机】请求 0.00 V 停机');
                    updateVoltageDraft(0.0, true);
                  }}
                  className="flex h-11 items-center justify-center gap-2 rounded-xl bg-red-600 text-sm font-semibold text-white hover:bg-red-700 cursor-pointer transition-colors"
                >
                  <OctagonAlert className="h-4 w-4" />
                  软件停机 (0V)
                </button>
              </div>
            </div>
          ) : (
            /* ================= 扭矩闭环控制面板 ================= */
            <div className="flex-1 flex flex-col justify-between p-4 space-y-3.5">
              <div className="space-y-3.5">
                {/* 设定扭矩 vs 下位机已接受对比窗 */}
                <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-3.5">
                  <div className="flex items-center justify-between text-xs font-medium text-slate-600">
                    <span className="flex items-center gap-1.5">
                      {torqueEnabled ? (
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                      ) : (
                        <ShieldAlert className="h-3.5 w-3.5 text-slate-400" />
                      )}
                      {torqueEnabled ? '闭环运行中' : '扭矩闭环待机'}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-medium ${
                        commTimeoutWarning
                          ? 'bg-red-50 text-red-700 border border-red-200'
                          : isTorqueSynced
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : 'bg-amber-50 text-amber-700 border border-amber-200'
                      }`}
                    >
                      {commTimeoutWarning ? (
                        <AlertCircle className="h-3 w-3" />
                      ) : isTorqueSynced ? (
                        <Check className="h-3 w-3" />
                      ) : (
                        <Clock className="h-3 w-3" />
                      )}
                      {commTimeoutWarning ? '通信超时' : isTorqueSynced ? '已同步' : '待下发'}
                    </span>
                  </div>
                  <div className="mt-2.5 flex items-baseline justify-between font-mono tnum">
                    <div>
                      <div className="text-xs text-slate-400">
                        设定目标 (SET)
                      </div>
                      <div className="text-3xl xl:text-4xl font-semibold text-slate-900">
                        {draftTorque.toFixed(3)} <span className="text-sm font-normal text-slate-400">N·m</span>
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-xs text-slate-400">
                        MCU 已接受
                      </div>
                      <div className="text-xl xl:text-2xl font-medium text-slate-600">
                        {appliedTorque.toFixed(3)} <span className="text-sm text-slate-400">N·m</span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* 双段式前馈与动态电压上限指示器 (Vff + 1.5V) */}
                <div className="rounded-xl border border-slate-200 bg-white p-3">
                  <div className="flex items-center justify-between text-xs font-medium text-slate-600">
                    <span>
                      前馈与电压上限 (Vmax = Vff + 1.5V)
                    </span>
                    <span className="rounded bg-slate-50 border border-slate-200 px-1.5 py-0.5 font-mono text-[10px] text-slate-500">
                      1V ⇋ 0.5 N·m
                    </span>
                  </div>

                  {/* 双色分段进度条 */}
                  <div className="my-2 h-2 w-full overflow-hidden rounded-full bg-slate-100 border border-slate-200/80 flex">
                    <div
                      className="h-full bg-sky-500 transition-all duration-150"
                      style={{ width: `${(acceptedVff / MAX_VOLTAGE) * 100}%` }}
                      title={`Vff: ${acceptedVff.toFixed(2)}V`}
                    />
                    <div
                      className="h-full bg-amber-400 transition-all duration-150"
                      style={{
                        width: `${((acceptedVmax - acceptedVff) / MAX_VOLTAGE) * 100}%`,
                      }}
                      title={`+1.5V Margin: +${(acceptedVmax - acceptedVff).toFixed(2)}V`}
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2.5 font-mono tnum">
                    <div className="rounded-lg border border-slate-200 bg-slate-50/60 px-3 py-2">
                      <span className="block text-xs text-slate-400">
                        前馈电压 Vff
                      </span>
                      <span className="text-base xl:text-lg font-semibold text-slate-900">
                        {acceptedVff.toFixed(2)} V
                      </span>
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-slate-50/60 px-3 py-2">
                      <span className="block text-xs text-slate-400">
                        动态上限 Vmax
                      </span>
                      <span className="text-base xl:text-lg font-semibold text-slate-900">
                        {acceptedVmax.toFixed(2)} V
                      </span>
                    </div>
                  </div>

                  {!isTorqueSynced && (
                    <div className="mt-2 rounded border border-amber-200 bg-amber-50/60 px-2 py-1 font-mono text-[10px] text-amber-800 tnum">
                      待下发预览 ({draftTorque.toFixed(2)} N·m): Vff={draftVff.toFixed(2)}V, Vmax={draftVmax.toFixed(2)}V
                    </div>
                  )}
                </div>

                {/* 控制参数 1：目标扭矩幅值推子与档位 */}
                <div className="rounded-xl border border-slate-200 bg-white p-3.5">
                  <div className="mb-1.5 flex items-center justify-between text-xs font-medium">
                    <span className="text-slate-700">
                      目标扭矩设定 (T_target)
                    </span>
                    <span className="font-mono text-slate-500">0.0 ~ {torqueLimit.toFixed(1)} N·m</span>
                  </div>
                  <div className="py-1.5">
                    <input
                      type="range"
                      min={0}
                      max={torqueLimit}
                      step={0.05}
                      value={draftTorque}
                      onChange={(e) => updateTorqueDraft(parseFloat(e.target.value), false)}
                      className="studio-fader-orange w-full"
                    />
                  </div>
                  <div className="mt-2 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => updateTorqueDraft(draftTorque - 0.1, false)}
                      className="h-10 w-16 rounded-lg border border-slate-200 bg-white font-mono text-sm font-semibold text-slate-700 hover:border-slate-300 hover:bg-slate-50 cursor-pointer"
                    >
                      -0.1
                    </button>
                    <input
                      type="number"
                      min={0}
                      max={torqueLimit}
                      step={0.05}
                      value={draftTorque}
                      onChange={(e) => updateTorqueDraft(parseFloat(e.target.value), false)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') sendTargetTorque(draftTorque);
                      }}
                      className="h-10 flex-1 rounded-lg border border-slate-200 bg-white text-center font-mono text-base font-semibold tnum text-slate-900 outline-none focus:border-slate-900"
                    />
                    <button
                      type="button"
                      onClick={() => updateTorqueDraft(draftTorque + 0.1, false)}
                      className="h-10 w-16 rounded-lg border border-slate-200 bg-white font-mono text-sm font-semibold text-slate-700 hover:border-slate-300 hover:bg-slate-50 cursor-pointer"
                    >
                      +0.1
                    </button>
                  </div>
                  <div className="mt-2.5 grid grid-cols-4 gap-1.5">
                    {TORQUE_PRESETS.map((t) => {
                      const active = Math.abs(draftTorque - t) < 0.05;
                      return (
                        <button
                          key={t}
                          type="button"
                          onClick={() => updateTorqueDraft(t, false)}
                          className={`rounded-lg border py-2 font-mono text-xs xl:text-sm font-semibold tnum cursor-pointer transition-colors ${
                            active
                              ? 'border-slate-900 bg-slate-900 text-white'
                              : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'
                          }`}
                        >
                          {t.toFixed(1)}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 控制参数 2：扭矩安全上限 (TorqueLimit ID 6) */}
                <div className="rounded-xl border border-slate-200 bg-white p-3.5">
                  <div className="mb-1.5 flex items-center justify-between text-xs font-medium">
                    <span className="text-slate-700">
                      扭矩上限 (TorqueLimit)
                    </span>
                    <span className="font-mono text-slate-400 text-[11px]">ID 6</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        handleUpdateTorqueLimit(Math.max(0.1, torqueLimit - 0.5))
                      }
                      className="h-9.5 w-14 rounded-lg border border-slate-200 bg-white font-mono text-sm font-semibold text-slate-700 hover:border-slate-300 hover:bg-slate-50 cursor-pointer"
                    >
                      -0.5
                    </button>
                    <input
                      type="number"
                      min={0.1}
                      max={10}
                      step={0.5}
                      value={draftParams[6] ?? torqueLimit.toFixed(2)}
                      onChange={(e) =>
                        setDraftParams((prev) => ({ ...prev, 6: e.target.value }))
                      }
                      className="h-9.5 flex-1 rounded-lg border border-slate-200 bg-white text-center font-mono text-base font-semibold tnum text-slate-900 outline-none focus:border-slate-900"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        handleUpdateTorqueLimit(Math.min(10.0, torqueLimit + 0.5))
                      }
                      className="h-9.5 w-14 rounded-lg border border-slate-200 bg-white font-mono text-sm font-semibold text-slate-700 hover:border-slate-300 hover:bg-slate-50 cursor-pointer"
                    >
                      +0.5
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        handleUpdateTorqueLimit(
                          parseFloat(draftParams[6] ?? String(torqueLimit))
                        )
                      }
                      className="h-9.5 rounded-lg bg-slate-900 px-3.5 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
                    >
                      更新上限
                    </button>
                  </div>
                </div>
              </div>

              {/* 扭矩闭环操作按钮组 */}
              <div className="space-y-2 pt-1">
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => sendTargetTorque(draftTorque)}
                    className="h-10 rounded-xl border border-amber-500 bg-amber-50 text-xs xl:text-sm font-semibold text-amber-900 hover:bg-amber-100 cursor-pointer transition-colors"
                  >
                    下发扭矩
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSetTorqueLoopEnabled(true)}
                    className="flex h-10 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 text-xs xl:text-sm font-semibold text-white hover:bg-emerald-700 cursor-pointer transition-colors"
                  >
                    <Play className="h-4 w-4" />
                    {torqueEnabled ? '运行中' : '开启闭环'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSetTorqueLoopEnabled(false)}
                    className="flex h-10 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white text-xs xl:text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer transition-colors"
                  >
                    <Square className="h-4 w-4" />
                    关闭闭环
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    appendLog('warn', '【紧急停机】请求 0.00 V 停机');
                    sendTargetVoltage(0.0);
                  }}
                  className="flex h-11.5 w-full items-center justify-center gap-2 rounded-xl bg-red-600 text-sm font-semibold text-white hover:bg-red-700 cursor-pointer active:scale-[0.98] transition-all"
                >
                  <OctagonAlert className="h-4.5 w-4.5" />
                  紧急停机 (0V)
                </button>
              </div>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
export default App;
