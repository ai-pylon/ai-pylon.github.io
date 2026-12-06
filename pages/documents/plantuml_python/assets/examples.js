/* Example PlantUML diagrams for the gallery — small + diverse to show the
   renderer's diagram-type coverage. */
window.PLANTUML_EXAMPLES = [
  { name: 'Sequence', type: 'sequence',
    src: '@startuml\nAlice -> Bob: Authentication Request\nBob --> Alice: Authentication Response\nAlice -> Bob: Another request\nBob --> Alice: Another response\n@enduml' },
  { name: 'Class', type: 'class',
    src: '@startuml\nclass Animal {\n  +name: String\n  +eat(): void\n}\nclass Dog\nAnimal <|-- Dog\n@enduml' },
  { name: 'Activity', type: 'activity',
    src: '@startuml\nstart\n:read input;\nif (valid?) then (yes)\n  :process;\nelse (no)\n  :report error;\nendif\nstop\n@enduml' },
  { name: 'State', type: 'state',
    src: '@startuml\n[*] --> Idle\nIdle --> Running : start\nRunning --> Idle : stop\nRunning --> [*] : shutdown\n@enduml' },
  { name: 'Component', type: 'component',
    src: '@startuml\n[Web] --> [API]\n[API] --> [DB]\n@enduml' },
  { name: 'Usecase', type: 'usecase',
    src: '@startuml\nactor User\nUser --> (Login)\nUser --> (Search)\n@enduml' },
  { name: 'RANUC (macros)', type: 'sequence', needsMacros: true,
    src: '@startuml\n!include %getenv("MKDOC_MACRO_FILE")\ntitle RANUC.2872 NR - Start Automated RRP\nPART_operator\nbox "NR RAN"\n  PART_CMF\n  PART_LM_Node\n  PART_RPCF\nend box\nRANSF_BEGIN(967, NR, License Status Change, "operator, CMF, LM_Node, RPCF")\nAutomated Radio Resource Partitioning (CXC 401 2729)\nFeatureState::featureState changed from DEACTIVATED to ACTIVATED\nRANSF_END\nSFNUC_START(RPCF, 2875, Start Automated RRP)\nrnote over RPCF\n  Continuous evaluation started by this use case.\nend rnote\nSFNUC_STOP(RPCF)\n@enduml' }
];
