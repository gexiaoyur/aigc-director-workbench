from __future__ import annotations

"""稳定 ID 不变前提下的场景/镜头显示编号重排。"""

import sqlite3


def active_shots(connection: sqlite3.Connection, scene_id: str) -> list[sqlite3.Row]:
    return connection.execute(
        """SELECT * FROM pipeline_shots
           WHERE scene_id=? AND COALESCE(deleted_at,'')=''
           ORDER BY sort_order,shot_no,created_at""",
        (scene_id,),
    ).fetchall()


def renumber_shots(connection: sqlite3.Connection, scene_id: str) -> list[str]:
    rows = active_shots(connection, scene_id)
    # 先移到不会与 UNIQUE(scene_id, shot_no) 冲突的临时区，再写最终编号。
    base = int(
        connection.execute(
            "SELECT COALESCE(MAX(ABS(shot_no)),0) FROM pipeline_shots WHERE scene_id=?",
            (scene_id,),
        ).fetchone()[0]
    ) + 100000
    for index, row in enumerate(rows, start=1):
        connection.execute(
            "UPDATE pipeline_shots SET shot_no=?,sort_order=? WHERE id=?",
            (base + index, index, row["id"]),
        )
    for index, row in enumerate(rows, start=1):
        connection.execute(
            "UPDATE pipeline_shots SET shot_no=?,sort_order=? WHERE id=?",
            (index, index, row["id"]),
        )
    return [str(row["id"]) for row in rows]


def renumber_scenes(connection: sqlite3.Connection, episode_id: str) -> list[str]:
    rows = connection.execute(
        """SELECT * FROM pipeline_scenes
           WHERE episode_id=? AND status!='已移除'
           ORDER BY sort_order,scene_no,created_at""",
        (episode_id,),
    ).fetchall()
    base = int(
        connection.execute(
            "SELECT COALESCE(MAX(ABS(scene_no)),0) FROM pipeline_scenes WHERE episode_id=?",
            (episode_id,),
        ).fetchone()[0]
    ) + 100000
    for index, row in enumerate(rows, start=1):
        connection.execute(
            "UPDATE pipeline_scenes SET scene_no=?,sort_order=? WHERE id=?",
            (base + index, index, row["id"]),
        )
    for index, row in enumerate(rows, start=1):
        connection.execute(
            "UPDATE pipeline_scenes SET scene_no=?,sort_order=? WHERE id=?",
            (index, index, row["id"]),
        )
    return [str(row["id"]) for row in rows]
