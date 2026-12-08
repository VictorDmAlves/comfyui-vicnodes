// Generated from sampler_specs.json.
export const SPECS = {
  "euler_ancestral": {
    "native": "SamplerEulerAncestral",
    "fields": [
      {
        "name": "eta",
        "kind": "float",
        "default": 1.0,
        "min": 0.0,
        "max": 100,
        "step": 0.01,
        "precision": 2,
        "tooltip": "Stochastic strength; exact behavior depends on the sampler."
      },
      {
        "name": "s_noise",
        "kind": "float",
        "default": 1.0,
        "min": 0.0,
        "max": 100,
        "step": 0.01,
        "precision": 2,
        "tooltip": "Multiplier for noise injected by the sampler, not the initial latent noise."
      }
    ],
    "model": false
  },
  "euler_ancestral_cfg_pp": {
    "native": "SamplerEulerAncestralCFGPP",
    "fields": [
      {
        "name": "eta",
        "kind": "float",
        "default": 1.0,
        "min": 0.0,
        "max": 1,
        "step": 0.01,
        "precision": 2,
        "tooltip": "Stochastic strength; exact behavior depends on the sampler."
      },
      {
        "name": "s_noise",
        "kind": "float",
        "default": 1.0,
        "min": 0.0,
        "max": 10,
        "step": 0.01,
        "precision": 2,
        "tooltip": "Multiplier for noise injected by the sampler, not the initial latent noise."
      }
    ],
    "model": false
  },
  "dpmpp_2s_ancestral": {
    "native": "SamplerDPMPP_2S_Ancestral",
    "fields": [
      {
        "name": "eta",
        "kind": "float",
        "default": 1.0,
        "min": 0.0,
        "max": 100,
        "step": 0.01,
        "precision": 2,
        "tooltip": "Stochastic strength; exact behavior depends on the sampler."
      },
      {
        "name": "s_noise",
        "kind": "float",
        "default": 1.0,
        "min": 0.0,
        "max": 100,
        "step": 0.01,
        "precision": 2,
        "tooltip": "Multiplier for noise injected by the sampler, not the initial latent noise."
      }
    ],
    "model": false
  },
  "dpmpp_2m_sde": {
    "native": "SamplerDPMPP_2M_SDE",
    "fields": [
      {
        "name": "solver_type",
        "kind": "combo",
        "default": "midpoint",
        "values": [
          "midpoint",
          "heun"
        ]
      },
      {
        "name": "eta",
        "kind": "float",
        "default": 1.0,
        "min": 0.0,
        "max": 100,
        "step": 0.01,
        "precision": 2,
        "tooltip": "Stochastic strength; exact behavior depends on the sampler."
      },
      {
        "name": "s_noise",
        "kind": "float",
        "default": 1.0,
        "min": 0.0,
        "max": 100,
        "step": 0.01,
        "precision": 2,
        "tooltip": "Multiplier for noise injected by the sampler, not the initial latent noise."
      },
      {
        "name": "noise_device",
        "kind": "combo",
        "default": "gpu",
        "values": [
          "gpu",
          "cpu"
        ]
      }
    ],
    "model": false
  },
  "dpmpp_3m_sde": {
    "native": "SamplerDPMPP_3M_SDE",
    "fields": [
      {
        "name": "eta",
        "kind": "float",
        "default": 1.0,
        "min": 0.0,
        "max": 100,
        "step": 0.01,
        "precision": 2,
        "tooltip": "Stochastic strength; exact behavior depends on the sampler."
      },
      {
        "name": "s_noise",
        "kind": "float",
        "default": 1.0,
        "min": 0.0,
        "max": 100,
        "step": 0.01,
        "precision": 2,
        "tooltip": "Multiplier for noise injected by the sampler, not the initial latent noise."
      },
      {
        "name": "noise_device",
        "kind": "combo",
        "default": "gpu",
        "values": [
          "gpu",
          "cpu"
        ]
      }
    ],
    "model": false
  },
  "dpmpp_sde": {
    "native": "SamplerDPMPP_SDE",
    "fields": [
      {
        "name": "eta",
        "kind": "float",
        "default": 1.0,
        "min": 0.0,
        "max": 100,
        "step": 0.01,
        "precision": 2,
        "tooltip": "Stochastic strength; exact behavior depends on the sampler."
      },
      {
        "name": "s_noise",
        "kind": "float",
        "default": 1.0,
        "min": 0.0,
        "max": 100,
        "step": 0.01,
        "precision": 2,
        "tooltip": "Multiplier for noise injected by the sampler, not the initial latent noise."
      },
      {
        "name": "r",
        "kind": "float",
        "default": 0.5,
        "min": 0.0,
        "max": 100.0,
        "step": 0.01,
        "precision": 2,
        "tooltip": ""
      },
      {
        "name": "noise_device",
        "kind": "combo",
        "default": "gpu",
        "values": [
          "gpu",
          "cpu"
        ]
      }
    ],
    "model": false
  },
  "er_sde": {
    "native": "SamplerER_SDE",
    "fields": [
      {
        "name": "solver_type",
        "kind": "combo",
        "default": "ER-SDE",
        "values": [
          "ER-SDE",
          "Reverse-time SDE",
          "ODE"
        ]
      },
      {
        "name": "max_stage",
        "kind": "int",
        "default": 3,
        "min": 1,
        "max": 3,
        "step": 1,
        "precision": 0
      },
      {
        "name": "eta",
        "kind": "float",
        "default": 1.0,
        "min": 0.0,
        "max": 10,
        "step": 0.01,
        "precision": 2,
        "tooltip": "Stochastic strength; exact behavior depends on the sampler."
      },
      {
        "name": "s_noise",
        "kind": "float",
        "default": 1.0,
        "min": 0.0,
        "max": 100,
        "step": 0.01,
        "precision": 2,
        "tooltip": "Multiplier for noise injected by the sampler, not the initial latent noise."
      }
    ],
    "model": false
  },
  "sa_solver": {
    "native": "SamplerSASolver",
    "fields": [
      {
        "name": "eta",
        "kind": "float",
        "default": 1.0,
        "min": 0.0,
        "max": 10,
        "step": 0.01,
        "precision": 2,
        "tooltip": "Stochastic strength; exact behavior depends on the sampler."
      },
      {
        "name": "sde_start_percent",
        "kind": "float",
        "default": 0.2,
        "min": 0.0,
        "max": 1,
        "step": 0.001,
        "precision": 3,
        "tooltip": ""
      },
      {
        "name": "sde_end_percent",
        "kind": "float",
        "default": 0.8,
        "min": 0.0,
        "max": 1,
        "step": 0.001,
        "precision": 3,
        "tooltip": ""
      },
      {
        "name": "s_noise",
        "kind": "float",
        "default": 1.0,
        "min": 0.0,
        "max": 100,
        "step": 0.01,
        "precision": 2,
        "tooltip": "Multiplier for noise injected by the sampler, not the initial latent noise."
      },
      {
        "name": "predictor_order",
        "kind": "int",
        "default": 3,
        "min": 1,
        "max": 6,
        "step": 1,
        "precision": 0
      },
      {
        "name": "corrector_order",
        "kind": "int",
        "default": 4,
        "min": 0,
        "max": 6,
        "step": 1,
        "precision": 0
      },
      {
        "name": "use_pece",
        "kind": "bool",
        "default": false
      },
      {
        "name": "simple_order_2",
        "kind": "bool",
        "default": false
      }
    ],
    "model": true
  },
  "seeds_2": {
    "native": "SamplerSEEDS2",
    "fields": [
      {
        "name": "solver_type",
        "kind": "combo",
        "default": "phi_1",
        "values": [
          "phi_1",
          "phi_2"
        ]
      },
      {
        "name": "eta",
        "kind": "float",
        "default": 1.0,
        "min": 0.0,
        "max": 100,
        "step": 0.01,
        "precision": 2,
        "tooltip": "Stochastic strength; exact behavior depends on the sampler."
      },
      {
        "name": "s_noise",
        "kind": "float",
        "default": 1.0,
        "min": 0.0,
        "max": 100,
        "step": 0.01,
        "precision": 2,
        "tooltip": "Multiplier for noise injected by the sampler, not the initial latent noise."
      },
      {
        "name": "r",
        "kind": "float",
        "default": 0.5,
        "min": 0.01,
        "max": 1,
        "step": 0.01,
        "precision": 2,
        "tooltip": ""
      }
    ],
    "model": false
  },
  "lms": {
    "native": "SamplerLMS",
    "fields": [
      {
        "name": "order",
        "kind": "int",
        "default": 4,
        "min": 1,
        "max": 100,
        "step": 1,
        "precision": 0
      }
    ],
    "model": false
  },
  "dpm_adaptive": {
    "native": "SamplerDPMAdaptative",
    "fields": [
      {
        "name": "order",
        "kind": "int",
        "default": 3,
        "min": 2,
        "max": 3,
        "step": 1,
        "precision": 0
      },
      {
        "name": "rtol",
        "kind": "float",
        "default": 0.05,
        "min": 0.0,
        "max": 100.0,
        "step": 0.01,
        "precision": 2,
        "tooltip": ""
      },
      {
        "name": "atol",
        "kind": "float",
        "default": 0.0078,
        "min": 0.0,
        "max": 100.0,
        "step": 0.01,
        "precision": 4,
        "tooltip": ""
      },
      {
        "name": "h_init",
        "kind": "float",
        "default": 0.05,
        "min": 0.0,
        "max": 100.0,
        "step": 0.01,
        "precision": 2,
        "tooltip": ""
      },
      {
        "name": "pcoeff",
        "kind": "float",
        "default": 0,
        "min": 0.0,
        "max": 100.0,
        "step": 0.01,
        "precision": 2,
        "tooltip": ""
      },
      {
        "name": "icoeff",
        "kind": "float",
        "default": 1,
        "min": 0.0,
        "max": 100.0,
        "step": 0.01,
        "precision": 2,
        "tooltip": ""
      },
      {
        "name": "dcoeff",
        "kind": "float",
        "default": 0,
        "min": 0.0,
        "max": 100.0,
        "step": 0.01,
        "precision": 2,
        "tooltip": ""
      },
      {
        "name": "accept_safety",
        "kind": "float",
        "default": 0.81,
        "min": 0.0,
        "max": 100.0,
        "step": 0.01,
        "precision": 2,
        "tooltip": ""
      },
      {
        "name": "eta",
        "kind": "float",
        "default": 0,
        "min": 0.0,
        "max": 100.0,
        "step": 0.01,
        "precision": 2,
        "tooltip": ""
      },
      {
        "name": "s_noise",
        "kind": "float",
        "default": 1.0,
        "min": 0.0,
        "max": 100,
        "step": 0.01,
        "precision": 2,
        "tooltip": "Multiplier for noise injected by the sampler, not the initial latent noise."
      }
    ],
    "model": false
  }
};
export const ALIASES = {
  "dpmpp_2m_sde_gpu": {
    "name": "dpmpp_2m_sde",
    "defaults": {
      "solver_type": "midpoint",
      "eta": 1.0,
      "s_noise": 1.0,
      "noise_device": "gpu"
    }
  },
  "dpmpp_2m_sde_heun": {
    "name": "dpmpp_2m_sde",
    "defaults": {
      "solver_type": "heun",
      "eta": 1.0,
      "s_noise": 1.0,
      "noise_device": "cpu"
    }
  },
  "dpmpp_2m_sde_heun_gpu": {
    "name": "dpmpp_2m_sde",
    "defaults": {
      "solver_type": "heun",
      "eta": 1.0,
      "s_noise": 1.0,
      "noise_device": "gpu"
    }
  },
  "dpmpp_3m_sde_gpu": {
    "name": "dpmpp_3m_sde",
    "defaults": {
      "eta": 1.0,
      "s_noise": 1.0,
      "noise_device": "gpu"
    }
  },
  "dpmpp_sde_gpu": {
    "name": "dpmpp_sde",
    "defaults": {
      "eta": 1.0,
      "s_noise": 1.0,
      "r": 0.5,
      "noise_device": "gpu"
    }
  },
  "sa_solver_pece": {
    "name": "sa_solver",
    "defaults": {
      "eta": 1.0,
      "sde_start_percent": 0.2,
      "sde_end_percent": 0.8,
      "s_noise": 1.0,
      "predictor_order": 3,
      "corrector_order": 4,
      "use_pece": true,
      "simple_order_2": false
    }
  },
  "exp_heun_2_x0": {
    "name": "seeds_2",
    "defaults": {
      "solver_type": "phi_2",
      "eta": 0.0,
      "s_noise": 1.0,
      "r": 1.0
    }
  },
  "exp_heun_2_x0_sde": {
    "name": "seeds_2",
    "defaults": {
      "solver_type": "phi_2",
      "eta": 1.0,
      "s_noise": 1.0,
      "r": 1.0
    }
  }
};
