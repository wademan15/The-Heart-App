
// STATUS: GOLDEN - DO NOT MODIFY
// === THE McSHARRY-CLIFFORD DYNAMICAL MODEL ===
// A 3D trajectory generator for synthetic ECG with autonomic modulation.
// Author: Dr. Aris

export interface SimulationState {
    voltage: number;
    trajectory: { x: number, y: number, z: number };
    bpm: number;
    phase: number;
    acc: { x: number, y: number, z: number }; 
    ppg: { val: number, redness: number }; // Added PPG Output
}

interface WaveParameter {
    name: string;
    a: number;      // Amplitude (mV)
    b: number;      // Width (Radians)
    theta: number;  // Center Angle (Radians)
}

// Standard Lead II Morphology Approximation
const ATRACTORS: WaveParameter[] = [
    { name: 'P', a: 0.15,  b: 0.25, theta: -Math.PI / 3 },      // Atrial Depolarization
    { name: 'Q', a: -0.15, b: 0.1,  theta: -Math.PI / 12 },     // Septal Depolarization
    { name: 'R', a: 1.2,   b: 0.1,  theta: 0 },                 // Ventricular Depolarization (Main Spike)
    { name: 'S', a: -0.25, b: 0.1,  theta: Math.PI / 12 },      // Late Ventricular Depolarization
    { name: 'T', a: 0.3,   b: 0.2,  theta: Math.PI / 2 }        // Ventricular Repolarization
];

export class BioSimEngine {
    // State Vectors
    private theta: number = 0; // Angular position on limit cycle (-PI to PI)
    private z: number = 0;     // Vertical position (Voltage)
    
    // Autonomic Drivers
    private breathPhase: number = 0;
    private mayerPhase: number = 0;
    private mainsPhase: number = 0; // Power line hum

    // Configuration
    private baseHr: number = 60;
    private sampleRate: number = 130; // Matches Polar H10
    
    // Dynamics
    private rsaGain: number = 12;   // Amplitude of RSA (BPM swing)
    private mayerGain: number = 4;  // Amplitude of Mayer waves (BPM swing)
    
    // Mechanical State
    private mechPhase: number = 0;

    constructor(sampleRate: number = 130) {
        this.sampleRate = sampleRate;
    }

    public nextSample(dt: number): SimulationState {
        // 1. Autonomic Modulation (HRV)
        // RSA: 0.25 Hz (15 breaths/min)
        // Mayer: 0.10 Hz (Baroreflex)
        this.breathPhase += 2 * Math.PI * 0.25 * dt;
        this.mayerPhase += 2 * Math.PI * 0.10 * dt;
        this.mainsPhase += 2 * Math.PI * 50.0 * dt; // 50Hz Hum

        // Instantaneous Heart Rate
        const rsaMod = Math.sin(this.breathPhase) * this.rsaGain;
        const mayerMod = Math.sin(this.mayerPhase) * this.mayerGain;
        const instHr = this.baseHr + rsaMod + mayerMod;

        // 2. Angular Velocity (dTheta/dt)
        // omega = 2 * PI * f
        const angularVelocity = (2 * Math.PI * instHr) / 60;
        
        this.theta += angularVelocity * dt;
        
        // Wrap Theta to -PI..PI
        if (this.theta > Math.PI) this.theta -= 2 * Math.PI;

        // 3. McSharry-Clifford Z-Axis Projection (Analytic)
        // z = sum( a_i * exp( -(theta - theta_i)^2 / (2 * b_i^2) ) )
        let z0 = 0;
        for (const w of ATRACTORS) {
            // Distance on circle (shortest path)
            let dTheta = this.theta - w.theta;
            if (dTheta > Math.PI) dTheta -= 2 * Math.PI;
            if (dTheta < -Math.PI) dTheta += 2 * Math.PI;

            z0 += w.a * Math.exp( -(dTheta * dTheta) / (2 * w.b * w.b) );
        }

        // 4. Clinical Noise Injection
        // Baseline Wander (Respiration linked)
        const baselineWander = Math.sin(this.breathPhase) * 0.05;
        
        // Mains Hum (50Hz)
        const mainsHum = Math.sin(this.mainsPhase) * 0.005;
        
        // EMG / Thermal Noise (Pinkish)
        const emgNoise = (Math.random() - 0.5) * 0.015;

        this.z = z0 + baselineWander + mainsHum + emgNoise;

        // 5. Trajectory (Limit Cycle)
        const x = Math.cos(this.theta);
        const y = Math.sin(this.theta);
        
        // NEW: Generate Synthetic Seismocardiogram (SCG) - The "Thud"
        // The mechanical heart beats slightly AFTER the electrical R-wave.
        // We delay the phase by ~30 degrees (approx 50-80ms at 60bpm)
        const delay = Math.PI / 6; 
        
        // Simulating the Aortic Valve opening (AO) peak
        // It's a sharp jerk, modeled by a high-frequency sine burst
        let accZ = 0;
        const mechTheta = this.theta - delay;
        
        // Only trigger the "Thud" when phase is near 0 (the R-peak equivalent)
        // Wrap for check
        let dMech = mechTheta;
        if (dMech > Math.PI) dMech -= 2*Math.PI;
        if (dMech < -Math.PI) dMech += 2*Math.PI;

        if (dMech > -0.2 && dMech < 0.2) {
            accZ = Math.sin(dMech * 20) * 0.5; // High freq kick
        }
        
        // Add Respiratory Sway (Breathing moves the body)
        accZ += Math.sin(this.breathPhase) * 0.05;
        
        // Add Micro-Tremor
        accZ += (Math.random() - 0.5) * 0.01;

        // PPG Generation
        const ppgPhase = this.theta - 1.5; 
        let ppgVal = 0;
        if (ppgPhase > -1 && ppgPhase < 1) {
            ppgVal = Math.pow(Math.cos(ppgPhase), 2) * 100;
        }
        ppgVal += Math.random() * 2;

        return {
            voltage: this.z,
            trajectory: { x, y, z: this.z },
            bpm: instHr,
            phase: this.theta,
            acc: { 
                x: baselineWander, // Chest expansion
                y: 0.98, // Gravity
                z: accZ // Seismocardiogram
            },
            ppg: { val: ppgVal, redness: 0.95 }
        };
    }

    public setBaseHeartRate(bpm: number) {
        // Smooth transition logic could go here
        this.baseHr = bpm;
    }
}
