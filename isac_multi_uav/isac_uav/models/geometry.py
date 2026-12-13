"""Converting between Cartesian positions and the (theta, phi, d) of Fig. 2."""
import numpy as np


def relative_spherical(uav_pos, user_pos):
    """
    Elevation theta (from +z), azimuth phi, and distance d of a user seen from a UAV.
    uav_pos = (x, y, h), user_pos = (x, y, 0). Works on arrays of users.
    """
    rel = np.asarray(user_pos, float) - np.asarray(uav_pos, float)
    d = np.linalg.norm(rel, axis=-1)
    theta = np.arccos(np.clip(rel[..., 2] / d, -1.0, 1.0))
    phi = np.arctan2(rel[..., 1], rel[..., 0])
    return theta, phi, d


def spherical_to_cartesian(uav_pos, theta, phi, d):
    """Inverse of relative_spherical; this is eq. (25) plus the UAV offset."""
    uav_pos = np.asarray(uav_pos, float)
    return uav_pos + np.stack([d * np.sin(theta) * np.cos(phi),
                               d * np.sin(theta) * np.sin(phi),
                               d * np.cos(theta)], axis=-1)


def horizontal_distance(a, b):
    a, b = np.asarray(a, float), np.asarray(b, float)
    return np.linalg.norm(a[..., :2] - b[..., :2], axis=-1)


def wrap_angle(x):
    """Wrap to (-pi, pi]."""
    return (np.asarray(x) + np.pi) % (2 * np.pi) - np.pi
