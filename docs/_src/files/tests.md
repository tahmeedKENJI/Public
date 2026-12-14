# `tests/test_building_blocks.py`

Thirteen tests, each checking one claim about an equation. Run them after any change.

## At a glance

| | |
|---|---|
| **Run** | `python -m isac_uav test`, or `python -m pytest tests -q` (about 5 s); `-m "not slow"` skips the SCA-IRM test (about 1 s) |
| **Config** | `pytest.ini` defines the `slow` marker |

## The idea in plain words

A test here is a **claim you can check**: "eq. (6) written as a Kronecker product equals our steering
vector", "path loss at 1 m equals Table III". If a later change breaks an equation, a test fails and names
the equation. The tests are also the shortest examples of how each function is called.

## The tests

| Test | Claim | Code under test |
|---|---|---|
| `test_steering_is_kronecker_product_eq6` | the steering vector equals a<sub>x</sub> ⊗ a<sub>y</sub> (eq. 6) | `UPA.steering` |
| `test_lag_identity_for_coverage_constraint` | the lag-sum shortcut equals a<sup>H</sup>Wa exactly, for a random W | `UPA.lag_op`, `lag_phasors` |
| `test_path_loss_matches_table_iii` | eq. (5) at 1 m, 30 GHz gives 61.9 dB | `path_loss_db` |
| `test_sinr_single_user_is_snr` | with one user, both (8) and (9) reduce to the SNR | `omni_sinr`, `directional_sinr` |
| `test_static_evolution_model_matches_straight_line_motion` | 50 steps of (11) follow a straight line to within 0.06° and 5 cm | `StaticUAVModel.g` |
| `test_mobile_model_measurement_matches_static_model` | (13)–(14) and (38) predict the same measurement for the same user | both `h` |
| `test_crlb_calibration_reproduces_fig7_slot1` | the Fig. 7 user is at θ = 138°; the omni echo gives a 99 % ellipse of 0.08–0.14 rad | `sensing`, `ellipse_params` |
| `test_chi2_constant` | χ²<sub>2</sub>(0.99) = 9.21 | `chi2_quantile` |
| `test_coverage_points_inside_ellipse_and_include_centre` | every coverage point is inside the ellipse, and the centre is included | `coverage_points` |
| `test_water_filling_sums_to_power` | the powers add up to the budget; a very weak user gets 0 | `water_filling` |
| `test_fermat_point_of_right_triangle` | the Fermat point of (0,0), (1,0), (0,1) is (0.211, 0.211) | `fermat_point` |
| `test_initial_preference_respects_kmax_and_radius` | no UAV gets more than K<sub>max</sub> users, none serves beyond 100 m | `initial_preference` |
| `test_sca_irm_returns_rank_one_feasible_beams` (slow) | the beams respect the power budget and are rank one | `sca_irm` |

## Reading a failure

pytest prints the test name, the line that failed and the values involved. Start from the test name,
which says which equation is broken. Then open that function's page in this walkthrough.

**Watch out.** The straight-line test has a loose tolerance on purpose: eq. (11) is a first-order
approximation, and the comment in the test explains the size of the drift.
