## Hand-off check 2026-12-18 (haiku, scripted)

FaberSEP Cache 0.12.0, Claude Code 2.1.353. Every dollar figure at Claude Opus 5.5 list prices (feature 12 NG-05). One run.

Grown session: 164.4K after 11 messages (target 150.0K); base prefix 44.0K; 20 follow-up messages per arm.

| Arm | Switch | Follow-up | Total | Peak context | Requests above 100K | Pays back | Note |
| :--- | ---: | ---: | ---: | ---: | ---: | :--- | :--- |
| stay | $0.000 | $0.890 | $0.890 | 177.3K | 20 |  |  |
| compact | $0.292 | $0.691 | $0.984 | 166.1K | 1 | not within 20 |  |
| hand-off | $0.243 | $0.980 | $1.224 | 170.1K | 3 | not within 20 |  |

SC-08 (hand-off total below stay and compact): not met.

| Message | stay context / cost | compact context / cost | hand-off context / cost |
| ---: | ---: | ---: | ---: |
| 1 | 167.0K / $0.065 | 53.7K / $0.206 | 51.5K / $0.126 |
| 2 | 167.9K / $0.047 | 54.9K / $0.027 | 53.2K / $0.033 |
| 3 | 168.5K / $0.043 | 56.3K / $0.033 | 56.2K / $0.066 |
| 4 | 169.0K / $0.043 | 57.1K / $0.023 | 57.1K / $0.025 |
| 5 | 169.6K / $0.046 | 57.7K / $0.031 | 59.2K / $0.081 |
| 6 | 170.3K / $0.047 | 58.8K / $0.028 | 61.1K / $0.038 |
| 7 | 171.0K / $0.041 | 59.5K / $0.021 | 62.5K / $0.062 |
| 8 | 171.3K / $0.038 | 60.0K / $0.018 | 63.1K / $0.020 |
| 9 | 171.7K / $0.039 | 60.4K / $0.021 | 64.0K / $0.042 |
| 10 | 172.1K / $0.040 | 61.0K / $0.020 | 64.6K / $0.022 |
| 11 | 172.5K / $0.045 | 61.5K / $0.034 | 66.4K / $0.061 |
| 12 | 173.2K / $0.045 | 62.7K / $0.031 | 68.2K / $0.055 |
| 13 | 173.7K / $0.044 | 63.4K / $0.024 | 69.0K / $0.028 |
| 14 | 174.3K / $0.041 | 64.0K / $0.021 | 70.0K / $0.041 |
| 15 | 174.7K / $0.040 | 64.5K / $0.019 | 70.4K / $0.021 |
| 16 | 175.1K / $0.046 | 65.0K / $0.031 | 72.1K / $0.060 |
| 17 | 175.8K / $0.048 | 66.0K / $0.030 | 73.1K / $0.034 |
| 18 | 176.5K / $0.043 | 66.7K / $0.024 | 74.3K / $0.045 |
| 19 | 176.9K / $0.040 | 67.3K / $0.021 | 74.7K / $0.023 |
| 20 | 177.3K / $0.051 | 67.8K / $0.029 | 77.3K / $0.098 |

The day report's model for the same hand-off (FR-09): old context 167.8K, new start 45.2K, switch $0.243, 34 follow-up requests, avoided $0.833, net $0.590, paid back at request 10. Its compact comparison: switch $0.542, context after 94.3K.

